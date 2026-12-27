import { entitlements, organizations, type Transaction, users, withOrg } from '@erxes/core-db';
import type { LANGUAGES } from '@erxes/core-db/enums';
import { eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { inOrder } from '~/lib/sequence';
import { appPageLink, sendEmail } from '~/modules/email/email';
import { languagesIn, spokenBy } from './languages';
import { ownersOf } from './owners';

type Language = (typeof LANGUAGES)[number];

type Said = Record<Language, { subject: string; body: string }>;

interface Standing {
  name: string;
  timezone: string;
  purgeAt: Date | null;
  /** Why it is closed; null while it is open. */
  reason: string | null;
  open: boolean;
  /** It was deleted until just now. */
  restored: boolean;
  /** The owner who deleted it, or who restored it just now; null: whoever runs the server did. */
  by: string | null;
}

const OPEN = { en: 'Open in erxes', mn: 'erxes-д нээх' };

const LIST = { en: 'Your workspaces', mn: 'Таны ажлын орчнууд' };

/** A day as people read it there: "January 26, 2027", "2027 оны нэгдүгээр сарын 26". */
const dayIn = (language: Language, timeZone: string, at: Date) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone }).format(at);

const deletedWords = ({ name, timezone, reason, by }: Standing, purgeAt: Date): Said => {
  const en = dayIn('en', timezone, purgeAt);
  const mn = dayIn('mn', timezone, purgeAt);

  if (by)
    return {
      en: {
        subject: `${by} deleted ${name}`,
        body: `It can be restored until ${en}. Then it is gone for good.`,
      },
      mn: {
        subject: `${by} “${name}” ажлын орчныг устгалаа`,
        body: `${mn} хүртэл сэргээх боломжтой. Дараа нь бүрмөсөн устна.`,
      },
    };

  const why = reason ? `${reason}\n\n` : '';

  return {
    en: { subject: `${name} was deleted`, body: `${why}It is gone for good on ${en}.` },
    mn: { subject: `${name} устгагдлаа`, body: `${why}Бүрмөсөн устах өдөр: ${mn}.` },
  };
};

/** What the owners read: that it was deleted, why it is closed, or that it is open. */
const words = (org: Standing): Said => {
  const { name, purgeAt, reason, open, restored, by } = org;

  if (purgeAt) return deletedWords(org, purgeAt);

  const now = open
    ? { en: 'Work goes on where it stopped.', mn: 'Ажил зогссон газраасаа үргэлжилнэ.' }
    : { en: reason ?? '', mn: reason ?? '' };

  if (by || (restored && !open)) {
    const still = open ? { en: '', mn: '' } : { en: 'It is still closed.', mn: 'Хаалттай хэвээр.' };

    return {
      en: {
        subject: by ? `${by} restored ${name}` : `${name} was restored`,
        body: `${still.en} ${now.en}`.trim(),
      },
      mn: {
        subject: by ? `${by} “${name}” ажлын орчныг сэргээлээ` : `${name} сэргээгдлээ`,
        body: `${still.mn} ${now.mn}`.trim(),
      },
    };
  }

  return open
    ? {
        en: { subject: `${name} is open again`, body: now.en },
        mn: { subject: `${name} дахин нээгдлээ`, body: now.mn },
      }
    : {
        en: { subject: `${name} is closed`, body: now.en },
        mn: { subject: `${name} хаагдлаа`, body: now.mn },
      };
};

/** A workspace the server just closed, or deleted: then it has a `purgeAt`. */
type Closed = Pick<Standing, 'name' | 'timezone' | 'purgeAt'>;

/** What one owner reads when the server closes or deletes several of theirs at once. */
const severalWords = (closed: Closed[], reason: string): Said => {
  const count = closed.length;
  const deleted = closed.some(({ purgeAt }) => purgeAt);

  const bodyIn = (language: Language) =>
    [
      reason,
      ...closed.map(({ name, timezone, purgeAt }) => {
        if (!purgeAt) return name;

        const day = dayIn(language, timezone, purgeAt);

        return language === 'en'
          ? `${name}: gone for good on ${day}.`
          : `${name}: бүрмөсөн устах өдөр ${day}.`;
      }),
    ].join('\n\n');

  return {
    en: {
      subject: `${count} of your workspaces ${deleted ? 'were deleted' : 'are closed'}`,
      body: bodyIn('en'),
    },
    mn: {
      subject: `Таны ${count} ажлын орчин ${deleted ? 'устгагдлаа' : 'хаагдлаа'}`,
      body: bodyIn('mn'),
    },
  };
};

/** A closed workspace and whom to tell of it. */
const closedWorkspace = async (system: Transaction, orgId: string) => {
  const languages = await languagesIn(system, orgId);

  return withOrg(orgId, async (tx) => {
    const [org] = await tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        country: organizations.country,
        timezone: organizations.timezone,
        purgeAt: organizations.purgeAt,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);

    const owners = (await ownersOf(tx, orgId)).flatMap(({ id, email }) =>
      email ? [{ email, language: languages.get(id) }] : [],
    );

    return org ? { ...org, owners } : null;
  });
};

type ClosedWorkspace = NonNullable<Awaited<ReturnType<typeof closedWorkspace>>>;

/** Each owner's email, with those of `closed` that are theirs. */
const byOwner = (closed: ClosedWorkspace[]) => {
  const told = closed.flatMap((workspace) =>
    workspace.owners.map((owner) => ({ ...owner, workspace })),
  );

  return Object.values(Object.groupBy(told, ({ email }) => email.toLowerCase())).flatMap((theirs) =>
    theirs?.[0] ? [{ first: theirs[0], theirs }] : [],
  );
};

/**
 * One email to each owner of the workspaces the server closed or deleted together, naming those of
 * theirs, in the transaction that changed them (`withSystem`). It goes out from the first of them.
 */
export const tellOwnersOfClosing = async (
  system: Transaction,
  orgIds: string[],
  reason: string,
) => {
  const closed: ClosedWorkspace[] = [];

  await inOrder(orgIds, async (orgId) => {
    const workspace = await closedWorkspace(system, orgId);

    if (workspace) closed.push(workspace);
  });

  await inOrder(byOwner(closed), ({ first, theirs }) => {
    const workspaces = theirs.map(({ workspace }) => workspace);
    const { orgId, country } = first.workspace;
    const language = theirs.find((one) => one.language)?.language;

    const said =
      workspaces.length === 1
        ? words({ ...first.workspace, reason, open: false, restored: false, by: null })
        : severalWords(workspaces, reason);

    return withOrg(orgId, (tx) =>
      sendEmail(
        tx,
        orgId,
        { to: first.email, template: 'message', data: said[spokenBy(language, country)] },
        { source: 'account' },
      ),
    );
  });
};

/** What a member goes by: their name, or their email without one. */
const nameOf = async (tx: Transaction, userId: string) => {
  const [member] = await tx
    .select({ name: sql<string>`coalesce(nullif(${users.fullName}, ''), ${users.email})` })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return member?.name ?? null;
};

/** Where the mail leads: the workspace, or the list where its owners restore it. */
const linkFor = async (tx: Transaction, { open, purgeAt, by }: Standing) => {
  if (open) return { label: OPEN, link: await appPageLink(tx, '/') };

  return purgeAt && by ? { label: LIST, link: `${config.app.url}/profile/workspaces` } : null;
};

/**
 * Emails the owners how the organisation stands now, in the transaction that changed it
 * (`withSystem`). `restored`: it was deleted until now, and the owner who restored it (`by`) isn't
 * told. An account email, so it goes out while the organisation is closed. It names its organisation,
 * as the statements that close one do (`deletion.ts`): never another's owners.
 */
export const tellOwnersOfStanding = async (
  system: Transaction,
  orgId: string,
  restored?: { by?: string },
) => {
  const languages = await languagesIn(system, orgId);

  await withOrg(orgId, async (tx) => {
    const [org] = await tx
      .select({
        name: organizations.name,
        country: organizations.country,
        timezone: organizations.timezone,
        purgeAt: organizations.purgeAt,
        deletedBy: organizations.deletedBy,
        status: entitlements.orgStatus,
        reason: sql<
          string | null
        >`coalesce(${organizations.deletedReason}, ${entitlements.closedReason})`,
      })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(eq(organizations.id, orgId))
      .limit(1);

    if (!org) return;

    const doer = restored?.by ?? org.deletedBy;

    const standing = {
      ...org,
      open: (org.status ?? 'active') === 'active',
      restored: restored !== undefined,
      by: doer && (await nameOf(tx, doer)),
    };

    const said = words(standing);
    const button = await linkFor(tx, standing);
    const owners = (await ownersOf(tx, orgId)).filter(({ id }) => id !== restored?.by);

    await sendEmail(
      tx,
      orgId,
      owners.flatMap(({ id, email }) => {
        if (!email) return [];

        const spoken = spokenBy(languages.get(id), org.country);

        return [
          {
            to: email,
            template: 'message' as const,
            data: {
              ...said[spoken],
              ...(button && { button: { label: button.label[spoken], link: button.link } }),
            },
          },
        ];
      }),
      { source: 'account' },
    );
  });
};
