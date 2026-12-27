import { entitlements, organizations, type Transaction, users, withOrg } from '@erxes/core-db';
import type { LANGUAGES } from '@erxes/core-db/enums';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { appPageLink, sendEmail } from '~/modules/email/email';
import { languagesIn, spokenBy } from './languages';

type Language = (typeof LANGUAGES)[number];

type Said = Record<Language, { subject: string; body: string }>;

interface Standing {
  name: string;
  timezone: string;
  purgeAt: Date | null;
  /** Why it is closed; null while it is open. */
  reason: string | null;
  open: boolean;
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
  const { name, purgeAt, reason, open, by } = org;

  if (purgeAt) return deletedWords(org, purgeAt);

  const now = open
    ? { en: 'Work goes on where it stopped.', mn: 'Ажил зогссон газраасаа үргэлжилнэ.' }
    : { en: reason ?? '', mn: reason ?? '' };

  if (by) {
    const still = open ? { en: '', mn: '' } : { en: 'It is still closed.', mn: 'Хаалттай хэвээр.' };

    return {
      en: { subject: `${by} restored ${name}`, body: `${still.en} ${now.en}`.trim() },
      mn: {
        subject: `${by} “${name}” ажлын орчныг сэргээлээ`,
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

const ownersOf = (tx: Transaction, orgId: string) =>
  tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .innerJoin(organizations, and(eq(organizations.id, users.orgId), eq(organizations.id, orgId)))
    .where(
      and(
        eq(users.role, 'owner'),
        eq(users.status, 'active'),
        eq(users.canSignIn, true),
        eq(users.isSupport, false),
      ),
    );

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
 * (`withSystem`); not the one who restored it, `restoredBy`. An account email, so it goes out while the organisation
 * is closed. It names its organisation, as the statements that close one do (`deletion.ts`): never
 * another's owners.
 */
export const tellOwnersOfStanding = async (
  system: Transaction,
  orgId: string,
  restoredBy?: string,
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
        reason: entitlements.closedReason,
      })
      .from(organizations)
      .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(eq(organizations.id, orgId))
      .limit(1);

    if (!org) return;

    const doer = restoredBy ?? org.deletedBy;

    const standing = {
      ...org,
      open: (org.status ?? 'active') === 'active',
      by: doer && (await nameOf(tx, doer)),
    };

    const said = words(standing);
    const button = await linkFor(tx, standing);
    const owners = (await ownersOf(tx, orgId)).filter(({ id }) => id !== restoredBy);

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
