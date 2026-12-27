import type { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { sessionCookieOptions } from '~/http/cookies';
import { readCookies } from '~/http/readCookies';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { signJwt, verifyJwt } from '~/lib/signing';
import { membershipIn } from '../personal/membership';

/**
 * Who signed out on this browser, and when: a member of one workspace, or a person of all of theirs.
 * A workspace with an old address has a session at each: signing out at one ends what the other
 * still holds, when the browser goes from there to today's.
 */

const COOKIE = 'erxes_left';

const TOKEN = { typ: 'erxes-left+jwt', audience: 'erxes-left' };

/** Most it remembers, the latest: all of a site's cookies travel in 8 KB (`memberSessions.ts`). */
const MEMBERS_MAX = 15;
const PEOPLE_MAX = 3;

const Left = z.object({
  members: z.array(z.object({ org: z.string(), id: z.string(), at: z.number() })),
  /** Accounts. */
  people: z.array(z.object({ id: z.string(), at: z.number() })),
});

const readLeft = async (req: Request) => {
  const token = readCookies(req.headers.cookie)[COOKIE];
  const left = token ? await verifyJwt(token, Left, TOKEN).catch(() => null) : null;

  return left ?? { members: [], people: [] };
};

/** The members who signed out of this workspace on this browser, the last one first. */
export const whoLeft = async (req: Request, orgId: string) => {
  const { members, people } = await readLeft(req);

  const theirs = await Promise.all(
    people.map(async ({ id, at }) => {
      const member = await membershipIn(id, orgId);

      return member ? [{ id: member.userId, at }] : [];
    }),
  );

  return [
    ...members.filter(({ org }) => org === orgId).map(({ id, at }) => ({ id, at })),
    ...theirs.flat(),
  ].toSorted((one, other) => other.at - one.at);
};

/** Remembers that this member, or this person with all their workspaces, signed out here. */
export const rememberLeft = async (
  req: Request,
  res: Response,
  { member, accountId }: { member?: { orgId: string; userId: string } | null; accountId?: string },
) => {
  if (!config.app.oldUrls.length || !(member ?? accountId)) return;

  const at = Math.floor(Date.now() / 1000);
  const { members, people } = await readLeft(req);

  const left = {
    members: member
      ? [
          { org: member.orgId, id: member.userId, at },
          ...members.filter(({ org, id }) => org !== member.orgId || id !== member.userId),
        ].slice(0, MEMBERS_MAX)
      : members,
    people: accountId
      ? [{ id: accountId, at }, ...people.filter(({ id }) => id !== accountId)].slice(0, PEOPLE_MAX)
      : people,
  };

  res.cookie(COOKIE, await signJwt(left, { ...TOKEN, expiresInSeconds: MAX_SESSION_SECONDS }), {
    ...sessionCookieOptions(req),
    // As long as a session from before may last.
    maxAge: MAX_SESSION_SECONDS * 1000,
  });
};
