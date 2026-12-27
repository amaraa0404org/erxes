import type { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { sessionCookieOptions } from '~/http/cookies';
import { readCookies } from '~/http/readCookies';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { signJwt, verifyJwt } from '~/lib/signing';

/**
 * Who signed out of which workspace on this browser, and when. A workspace with an old address has
 * a session at each: signing out at one ends what the other still holds, when the browser goes
 * from there to today's.
 */

const COOKIE = 'erxes_left';

const TOKEN = { typ: 'erxes-left+jwt', audience: 'erxes-left' };

/** Most workspaces it remembers, the latest: a browser keeps 4 KB. */
const ORGS_MAX = 30;

const Left = z.object({
  orgs: z.array(z.object({ org: z.string(), id: z.string(), at: z.number() })),
});

const readLeft = async (req: Request) => {
  const token = readCookies(req.headers.cookie)[COOKIE];

  return (token && (await verifyJwt(token, Left, TOKEN).catch(() => null))?.orgs) || [];
};

/** The member who signed out of this workspace last on this browser. */
export const whoLeft = async (req: Request, orgId: string) =>
  (await readLeft(req)).find(({ org }) => org === orgId);

/** Remembers that these members signed out here. */
export const rememberLeft = async (
  req: Request,
  res: Response,
  members: { orgId: string; userId: string }[],
) => {
  if (!config.app.oldUrls.length || !members.length) return;

  const at = Math.floor(Date.now() / 1000);
  const now = members.map(({ orgId, userId }) => ({ org: orgId, id: userId, at }));
  const before = (await readLeft(req)).filter(({ org }) => now.every((row) => row.org !== org));
  const orgs = [...now, ...before].slice(0, ORGS_MAX);

  res.cookie(COOKIE, await signJwt({ orgs }, { ...TOKEN, expiresInSeconds: MAX_SESSION_SECONDS }), {
    ...sessionCookieOptions(req),
    // As long as a session from before may last.
    maxAge: MAX_SESSION_SECONDS * 1000,
  });
};
