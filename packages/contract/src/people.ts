import { accounts } from '@erxes/core-db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { base } from './authBase';
import { Id } from './common';
import { User, UserStatus } from './users';
import { InviteRole } from './values';

/**
 * Someone with an account on this server, as anyone who may invite sees them. Never an email
 * address, nor which workspaces they are in.
 */
export const FoundPerson = createSelectSchema(accounts)
  .pick({ id: true, username: true, fullName: true, avatarUrl: true })
  .extend({
    username: z.string(),
    /**
     * Why they can't be invited now: `active` on the team, `invited` and still to answer, or
     * `disabled` when they declined for good. Null when they can be.
     */
    status: UserStatus.nullable(),
  });

export type FoundPerson = z.infer<typeof FoundPerson>;

/** How many people a search answers with at most. */
export const PEOPLE_FOUND_MAX = 6;

/** People across the server's workspaces, to invite into this one (CORE_MULTI_ORG). */
export const peopleContract = {
  search: base
    .route({
      method: 'GET',
      path: '/people',
      summary: 'Find people to invite',
      description:
        'People with an account on this server: by the start of their username (2 characters or more), or by their whole email address. At most 6, without their email. Signed-in people only: 401 UNAUTHORIZED on a server without accounts, 429 TOO_MANY_REQUESTS past 60 a minute or 600 an hour',
    })
    .input(z.object({ query: z.string().trim().min(2).max(254) }))
    .output(z.object({ data: z.array(FoundPerson).max(PEOPLE_FOUND_MAX) })),
  invite: base
    .route({
      method: 'POST',
      path: '/people/invitations',
      successStatus: 201,
      summary: 'Invite a person by their account',
      description:
        'Invites someone `search` found. Their email stays hidden (`email: null`) until they accept. Whoever declined, left or let an invitation run out can be invited again. 409 TAKEN when they are a member or invited already, 400 LIMIT_EXCEEDED when they declined 3 times, 429 TOO_MANY_REQUESTS past 60 an hour',
    })
    .input(z.object({ accountId: Id, role: InviteRole.default('member') }))
    .output(User),
};
