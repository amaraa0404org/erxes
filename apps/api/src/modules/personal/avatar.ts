import { AVATAR_CONTENT_TYPES } from '@erxes/core-db/enums';
import { accounts, newId, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { hmacSha256, randomToken, safeEqual } from '~/lib/crypto';
import { storage } from '../files/storage';
import type { Person } from './session';
import { clearAvatarFromWorkspaces, syncWorkspaces } from './syncProfile';

export const AVATAR_PREFIX = '/core/v1/avatars/';

const AvatarUploadGrant = z.object({
  accountId: z.string().min(1),
  id: z.string().min(1),
  key: z.string().min(1),
  contentType: z.enum(AVATAR_CONTENT_TYPES),
  size: z.int().min(1),
  exp: z.number(),
});

type AvatarUploadGrant = z.infer<typeof AvatarUploadGrant>;

const signingKey = () =>
  Buffer.from(hmacSha256(config.auth.jwtSecret, 'core-personal-avatar-v1', 'hex'), 'hex');

const sign = (payload: string) => hmacSha256(signingKey(), payload, 'base64url');

const signUploadToken = (grant: AvatarUploadGrant) => {
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');

  return `${payload}.${sign(payload)}`;
};

const HOUR = 3_600_000;

const previewSignature = (accountId: string, until: string) =>
  sign(`preview:${accountId}:${until}`);

/**
 * A person's picture as someone who isn't their teammate may see it, for an hour or two: what a
 * people search shows. Pictures from elsewhere pass as they are.
 */
export const previewAvatar = (accountId: string, avatarUrl: string | null) => {
  if (!avatarUrl?.startsWith(AVATAR_PREFIX)) return avatarUrl;

  const until = String((Math.floor(Date.now() / HOUR) + 2) * HOUR);

  return `${avatarUrl}${avatarUrl.includes('?') ? '&' : '?'}preview=${until}.${previewSignature(accountId, until)}`;
};

/** Whether `previewAvatar` made this `preview` for the account, and it still holds. */
export const isPreview = (accountId: string, preview: unknown) => {
  if (typeof preview !== 'string') return false;

  const [until = '', signature = ''] = preview.split('.');

  return Number(until) > Date.now() && safeEqual(previewSignature(accountId, until), signature);
};

const readUploadToken = (token: string): AvatarUploadGrant | null => {
  const [payload, signature] = token.split('.');

  if (!payload || !signature || !safeEqual(sign(payload), signature)) return null;

  try {
    const parsed = AvatarUploadGrant.safeParse(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    );

    if (!parsed.success || parsed.data.exp < Math.floor(Date.now() / 1000)) return null;

    return parsed.data;
  } catch {
    return null;
  }
};

const finalKey = (id: string) => {
  const now = new Date();

  return `avatars/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}`;
};

/** Step 1: issue a signed temporary upload target and completion token for a personal avatar. */
export const createAvatarUpload = async (
  person: Person,
  input: { contentType: (typeof AVATAR_CONTENT_TYPES)[number]; size: number },
) => {
  const id = newId();
  const key = `uploads/avatars/${id}/${randomToken(12, 'hex')}`;
  const expiresIn = config.files.linkTtlSeconds;

  const target = await storage().uploadTarget(key, {
    contentType: input.contentType,
    size: input.size,
    expiresIn,
  });

  const token = signUploadToken({
    accountId: person.accountId,
    id,
    key,
    contentType: input.contentType,
    size: input.size,
    exp: Math.floor(Date.now() / 1000) + expiresIn,
  });

  return {
    token,
    upload: {
      method: 'PUT' as const,
      url: target.url,
      headers: target.headers,
    },
  };
};

/** Step 2: verify uploaded bytes, promote to permanent storage, and sync across workspaces. */
export const completeAvatarUpload = async (person: Person, token: string) => {
  const grant = readUploadToken(token);

  if (!grant || grant.accountId !== person.accountId) {
    throw fail('UPLOAD_INCOMPLETE', 'This upload link has expired; choose a photo again');
  }

  const store = storage();
  const stored = await store.stat(grant.key);

  if (!stored) {
    throw fail('UPLOAD_INCOMPLETE', 'The file has not been uploaded yet');
  }

  if (stored.size !== grant.size) {
    await store.remove(grant.key).catch(() => undefined);
    throw fail(
      'UPLOAD_INCOMPLETE',
      'The uploaded file does not match the declared size; upload it again',
    );
  }

  const targetKey = finalKey(grant.id);

  try {
    await store.promote(grant.key, targetKey, stored);
  } catch {
    throw fail('UPLOAD_CHANGED', 'The file changed while it was being checked; upload it again');
  }

  const avatarUrl = `${AVATAR_PREFIX}${person.accountId}?v=${grant.id}`;

  const previousKey = await withAccount(person.accountId, async (tx) => {
    const [existing] = await tx
      .select({ avatarKey: accounts.avatarKey })
      .from(accounts)
      .where(eq(accounts.id, person.accountId))
      .limit(1);

    await tx
      .update(accounts)
      .set({
        avatarUrl,
        avatarKey: targetKey,
        avatarContentType: grant.contentType,
        updatedAt: sql`now()`,
      })
      .where(eq(accounts.id, person.accountId));

    return existing?.avatarKey ?? null;
  });

  if (previousKey && previousKey !== targetKey) {
    await store.remove(previousKey).catch(() => undefined);
  }

  await syncWorkspaces(person, { avatarUrl });

  return { avatarUrl };
};

/** Removes the personal avatar from the account, storage, and linked workspaces. */
export const removeAvatar = async (person: Person) => {
  const previous = await withAccount(person.accountId, async (tx) => {
    const [existing] = await tx
      .select({ avatarKey: accounts.avatarKey, avatarUrl: accounts.avatarUrl })
      .from(accounts)
      .where(eq(accounts.id, person.accountId))
      .limit(1);

    await tx
      .update(accounts)
      .set({
        avatarUrl: null,
        avatarKey: null,
        avatarContentType: null,
        updatedAt: sql`now()`,
      })
      .where(eq(accounts.id, person.accountId));

    return existing ?? null;
  });

  if (previous?.avatarKey) {
    await storage()
      .remove(previous.avatarKey)
      .catch(() => undefined);
  }

  await clearAvatarFromWorkspaces(person, previous?.avatarUrl ?? null);

  return { ok: true as const };
};
