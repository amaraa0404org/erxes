import { accounts, users, withAccount, withOrg } from '@erxes/core-db';
import { and, eq, like, ne, or } from 'drizzle-orm';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { personOfCookie } from '~/http/accountSession';
import { sessionClaims } from '~/http/auth';
import { fail, notFound } from '~/http/errors';
import { memberOf } from '~/http/members';
import { storage } from '../files/storage';
import { take } from '../signInServer/onceRows';
import { isPreview } from './avatar';
import { AVATAR_PREFIX, PICTURE } from './avatarAddress';
import { membershipsOf } from './membership';

const AccountId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** Whose photo the caller may see: their own, and their teammates' in these organisations. */
const callerAccess = async (
  req: Request,
): Promise<{ accountId: string | null; orgIds: string[] }> => {
  const person = await personOfCookie(req);

  if (person) {
    const spaces = await membershipsOf(person.accountId);

    return { accountId: person.accountId, orgIds: spaces.map((space) => space.orgId) };
  }

  const claims = await sessionClaims(req, { bearer: true });

  if (!claims || !(await memberOf(claims.orgId, claims.userId, claims.sessionVersion))) {
    throw fail('UNAUTHORIZED', 'Sign in to continue');
  }

  return { accountId: null, orgIds: [claims.orgId] };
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
              // Someone invited shows with the picture they were found by.
              ne(users.status, 'disabled'),
              or(eq(users.avatarUrl, base), like(users.avatarUrl, `${base}?%`)),
            ),
          )
          .limit(1),
      ),
    ),
  );

  return matches.some((rows) => rows.length > 0);
};

/** Whether the sign-in server asks, for the person themselves: it left a word that works once. */
const forSignInServer = async (accountId: string, once: unknown) =>
  typeof once === 'string' && (await take(PICTURE, once, z.string())) === accountId;

/** Whether whoever asks may see this person's picture. */
const maySee = async (req: Request, accountId: string) => {
  if (await forSignInServer(accountId, req.query.once)) return true;

  const access = await callerAccess(req);

  return (
    access.accountId === accountId ||
    isPreview(accountId, req.query.preview) ||
    sharedWithOrg(accountId, access.orgIds)
  );
};

/**
 * `GET /core/v1/avatars/:accountId`: serves a personal profile photo to the person themselves,
 * a signed-in teammate in a shared workspace, or whoever found them to invite, redirecting to a
 * short-lived storage link.
 */
export const personalAvatarRouter = Router();

personalAvatarRouter.get('/avatars/:accountId', async (req, res) => {
  const parsed = AccountId.safeParse(req.params.accountId);

  if (!parsed.success) throw notFound('Avatar');

  const targetAccountId = parsed.data;

  if (!(await maySee(req, targetAccountId))) throw notFound('Avatar');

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
