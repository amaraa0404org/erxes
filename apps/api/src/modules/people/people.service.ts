import { PEOPLE_FOUND_MAX, UserEmail, USERNAME_MAX } from '@erxes/core-contract';
import { accounts, requestOrgId, withOrg, withSystem } from '@erxes/core-db';
import { and, asc, eq, isNotNull, like, sql } from 'drizzle-orm';
import { personLimit } from '~/http/rateLimit';
import { startsWithPattern } from '~/lib/keyset';
import { type CoreContext } from '~/orpc';
import { previewAvatar } from '../personal/avatar';
import { personOf } from '../personal/session';
import { hasRefused } from '../users/inviteAgain';
import { isTaken, type Place, placesOf } from './places';

/** A search per pause in typing, never enough to read the server's people out. */
const countSearch = personLimit('people-search', [
  { windowSeconds: 60, max: 60 },
  { windowSeconds: 3600, max: 600 },
]);

/** The name people see; an address someone typed as their name stays unseen. */
export const shownName = sql<
  string | null
>`case when position('@' in ${accounts.fullName}) = 0 then ${accounts.fullName} end`;

const USERNAME_START = new RegExp(`^[a-z0-9_.]{2,${USERNAME_MAX}}$`);

/** Who the words mean: one person by their whole address, or those whose username starts so. */
const matching = (query: string) => {
  const words = query.toLowerCase();

  if (UserEmail.safeParse(words).success) {
    return and(eq(accounts.email, words), eq(accounts.emailVerified, true));
  }

  const start = words.replace(/^@/, '');

  return USERNAME_START.test(start) ? like(accounts.username, startsWithPattern(start)) : undefined;
};

/** Why this person can't be invited now: their member's status, `disabled` once they declined for good. */
const statusOf = (places: Place[]) => {
  const taken = places.find(isTaken);

  if (taken) return taken.member.status;

  return hasRefused(places.map(({ member }) => member)) ? ('disabled' as const) : null;
};

/** People on this server to invite, each with where they stand in the caller's organisation. */
export const searchPeople = async (context: CoreContext, query: string) => {
  const { accountId } = personOf(context);
  const who = matching(query);

  await countSearch(accountId);

  if (!who) return { data: [] };

  const found = await withSystem('people to invite', (tx) =>
    tx
      .select({
        id: accounts.id,
        email: accounts.email,
        username: sql<string>`${accounts.username}`,
        fullName: shownName,
        avatarUrl: accounts.avatarUrl,
      })
      .from(accounts)
      .where(and(who, isNotNull(accounts.username), isNotNull(accounts.fullName)))
      .orderBy(sql`char_length(${accounts.username})`, asc(accounts.username))
      .limit(PEOPLE_FOUND_MAX),
  );

  const places = await withOrg(requestOrgId(), (tx) =>
    placesOf(
      tx,
      found.map(({ id, email }) => ({ accountId: id, email })),
    ),
  );

  // The output schema leaves the email out.
  return {
    data: found.map((person, index) => ({
      ...person,
      avatarUrl: previewAvatar(person.id, person.avatarUrl),
      status: statusOf(places[index] ?? []),
    })),
  };
};
