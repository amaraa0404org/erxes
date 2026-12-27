import {
  accountMembers,
  accounts,
  entitlements,
  organizations,
  type Transaction,
  users,
} from '@erxes/core-db';
import type { LANGUAGES } from '@erxes/core-db/enums';
import { and, eq } from 'drizzle-orm';
import { localDay } from '~/lib/orgTime';
import { appPageLink, sendEmail } from '~/modules/email/email';

type Language = (typeof LANGUAGES)[number];

interface Organization {
  name: string;
  country: string | null;
  timezone: string;
  purgeAt: Date | null;
}

const OPEN = { en: 'Open in erxes', mn: 'erxes-д нээх' };

/** What the owners read: the date it is removed for good, why it is closed, or that it is open. */
const words = (org: Organization, reason: string | null, open: boolean) => {
  if (org.purgeAt) {
    const day = localDay(org.timezone, org.purgeAt);

    return {
      en: {
        subject: `${org.name} was deleted`,
        body: `It can be restored until ${day}. Then it is removed for good.`,
      },
      mn: {
        subject: `${org.name} устгагдлаа`,
        body: `${day} хүртэл сэргээх боломжтой. Дараа нь бүрмөсөн устна.`,
      },
    };
  }

  if (open)
    return {
      en: { subject: `${org.name} is open again`, body: 'Work goes on where it stopped.' },
      mn: { subject: `${org.name} дахин нээгдлээ`, body: 'Ажил зогссон газраасаа үргэлжилнэ.' },
    };

  return {
    en: { subject: `${org.name} is closed`, body: reason ?? '' },
    mn: { subject: `${org.name} хаагдлаа`, body: reason ?? '' },
  };
};

const ownersOf = (tx: Transaction, orgId: string) =>
  tx
    .select({ email: users.email, language: accounts.language })
    .from(users)
    .innerJoin(organizations, and(eq(organizations.id, users.orgId), eq(organizations.id, orgId)))
    .leftJoin(
      accountMembers,
      and(eq(accountMembers.orgId, users.orgId), eq(accountMembers.userId, users.id)),
    )
    .leftJoin(accounts, eq(accounts.id, accountMembers.accountId))
    .where(
      and(
        eq(users.role, 'owner'),
        eq(users.status, 'active'),
        eq(users.canSignIn, true),
        eq(users.isSupport, false),
      ),
    );

/**
 * Emails the owners how the organisation stands now, in the transaction that changed it (`withOrg`).
 * An account email, so it goes out while the organisation is closed. It names its organisation, as
 * the statements that close one do (`deletion.ts`): never another's owners.
 */
export const tellOwnersOfStanding = async (tx: Transaction, orgId: string) => {
  const [org] = await tx
    .select({
      name: organizations.name,
      country: organizations.country,
      timezone: organizations.timezone,
      purgeAt: organizations.purgeAt,
      status: entitlements.orgStatus,
      reason: entitlements.closedReason,
    })
    .from(organizations)
    .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
    .where(eq(organizations.id, orgId))
    .limit(1);

  if (!org) return;

  const open = (org.status ?? 'active') === 'active';
  const said = words(org, org.reason, open);
  const owners = await ownersOf(tx, orgId);
  const page = open ? await appPageLink(tx, '/') : null;

  await sendEmail(
    tx,
    orgId,
    owners.flatMap(({ email, language }) => {
      if (!email) return [];

      const spoken: Language =
        (language ?? (org.country === 'MN' ? 'mn' : 'en')) === 'mn' ? 'mn' : 'en';

      return [
        {
          to: email,
          template: 'message' as const,
          data: { ...said[spoken], ...(page && { button: { label: OPEN[spoken], link: page } }) },
        },
      ];
    }),
    { source: 'account' },
  );
};
