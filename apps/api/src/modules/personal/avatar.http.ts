import { accounts, users, withAccount, withOrg } from '@erxes/core-db';
import { and, eq, like, or } from 'drizzle-orm';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { readCookies, SESSION_COOKIE } from '~/http/cookies';
import { fail, notFound } from '~/http/errors';
import { memberOf } from '~/http/members';
import { accessClaimsOf } from '~/http/session';
import { storage } from '../files/storage';
import { resolveMyAccount } from '../profile/personalAccount';
import { AVATAR_PREFIX } from './avatar';
import { accessible, accountCookie, legacyPerson } from './session';

const AccountId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const callerAccess = async (
  req: Request,
): Promise<{ accountId: string | null; orgIds: string[] }> => {
  const cookie = readCookies(req.headers.cookie)[SESSION_COOKIE] ?? '';
  const header = req.headers.authorization ?? '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = cookie || bearer;

  if (!token) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const claims = await accessClaimsOf(token);

  if (claims) {
    const member = await memberOf(claims.org, claims.sub, claims.sv);

    if (!member) throw fail('UNAUTHORIZED', 'Sign in to continue');

    const home = { orgId: claims.org, userId: claims.sub, sessionVersion: claims.sv };

    if (config.auth.multiOrg) {
      const person = await legacyPerson(home);

      if (person) {
        const spaces = await accessible(person);

        return { accountId: person.accountId, orgIds: spaces.map((space) => space.orgId) };
      }
    }

    const own = await resolveMyAccount(home);

    return { accountId: own.accountId, orgIds: [claims.org] };
  }

  if (cookie) {
    const person = await accountCookie(cookie);

    if (person) {
      const spaces = await accessible(person);

      return { accountId: person.accountId, orgIds: spaces.map((space) => space.orgId) };
    }
  }

  throw fail('UNAUTHORIZED', 'Sign in to continue');
};

const sharedWithOrg = async (targetAccountId: string, orgIds: string[]) => {
  if (orgIds.length === 0) return false;
  const base = `${AVATAR_PREFIX}${targetAccountId}`;

  const matches = await Promise.all(
    orgIds.map((orgId) =>
      withOrg(orgId, (tx) =>
        tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.status, 'active'),
              or(eq(users.avatarUrl, base), like(users.avatarUrl, `${base}?%`)),
            ),
          )
          .limit(1),
      ),
    ),
  );

  return matches.some((rows) => rows.length > 0);
};

/**
 * `GET /core/v1/avatars/:accountId`: serves a personal profile photo to the person themselves
 * or any signed-in teammate in a shared workspace, redirecting to a short-lived storage link.
 */
export const personalAvatarRouter = Router();

personalAvatarRouter.get('/avatars/:accountId', async (req, res) => {
  const parsed = AccountId.safeParse(req.params.accountId);

  if (!parsed.success) throw notFound('Avatar');

  const targetAccountId = parsed.data;
  const access = await callerAccess(req);

  const allowed =
    access.accountId === targetAccountId || (await sharedWithOrg(targetAccountId, access.orgIds));

  if (!allowed) throw notFound('Avatar');

  const [row] = await withAccount(targetAccountId, (tx) =>
    tx
      .select({ avatarKey: accounts.avatarKey, avatarContentType: accounts.avatarContentType })
      .from(accounts)
      .where(eq(accounts.id, targetAccountId))
      .limit(1),
  );

  if (!row?.avatarKey || !row.avatarContentType) throw notFound('Avatar');

  const url = await storage().downloadUrl(row.avatarKey, {
    name: 'avatar',
    contentType: row.avatarContentType,
    inline: true,
    expiresIn: config.files.linkTtlSeconds,
  });

  res.setHeader('Cache-Control', 'private, no-store');
  res.redirect(302, url);
});
