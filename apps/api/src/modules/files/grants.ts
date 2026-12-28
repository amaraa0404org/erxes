import { CORE_API_PREFIX } from '@erxes/core-contract';
import { FILE_GRANT_OPS } from '@erxes/core-db/enums';
import { z } from 'zod';
import { config } from '~/config';
import { jwtSecrets } from '~/lib/coreKey';
import { hmacSha256, safeEqual } from '~/lib/crypto';
import type { Storage } from './storage';

/** What core's own signed link allows: write (`put`) or read (`get`) one key, until `exp`. */
const FileGrant = z.object({
  op: z.enum(FILE_GRANT_OPS),
  key: z.string(),
  exp: z.number(),
  /** put: exact size and type the bytes must have. */
  size: z.number().optional(),
  contentType: z.string().optional(),
  /** get: how to serve them. */
  name: z.string().optional(),
  inline: z.boolean().optional(),
});

export type FileGrant = z.infer<typeof FileGrant>;

/** A file's own key, or an upload's temporary one. */
const KEY =
  /^([A-Za-z0-9]+\/\d{4}\/\d{2}\/[A-Za-z0-9]+|uploads\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[a-f0-9]+)$/;

/** Core's own keys (a file's or an upload's), as opposed to erxes 3.x ones. */
export const isCoreKey = (key: string) => KEY.test(key) || key.startsWith('uploads/');

const sign = (secret: string, payload: string) =>
  hmacSha256(Buffer.from(hmacSha256(secret, 'core-files-v1', 'hex'), 'hex'), payload, 'base64url');

const signGrant = (grant: FileGrant) => {
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');

  return `${payload}.${sign(config.auth.jwtSecret, payload)}`;
};

const grantOf = (payload: string) => {
  try {
    return FileGrant.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))).data;
  } catch {
    // Signed by core, so it parses: a payload that doesn't is treated as forged.
    return undefined;
  }
};

/** The grant in a signed token, or null if it is forged or expired. */
export const readGrant = (token: string): FileGrant | null => {
  const [payload, signature] = token.split('.');

  if (!payload || !signature) {
    return null;
  }

  if (!jwtSecrets().some((secret) => safeEqual(sign(secret, payload), signature))) {
    return null;
  }

  const grant = grantOf(payload);

  if (!grant || grant.exp < Math.floor(Date.now() / 1000) || !KEY.test(grant.key)) {
    return null;
  }

  return grant;
};

/** Throws for a key core didn't make. */
export const assertKey = (key: string) => {
  if (!KEY.test(key)) throw new Error('invalid storage key');
};

const signedPath = (token: string) => `${CORE_API_PREFIX}/files/signed/${token}`;

const expiry = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;

/** Links to core itself (`files.http.ts`), for bytes that have no address of their own. */
export const signedLinks: Pick<Storage, 'uploadTarget' | 'downloadUrl'> = {
  async uploadTarget(key, request) {
    const token = signGrant({
      op: 'put',
      key,
      exp: expiry(request.expiresIn),
      size: request.size,
      contentType: request.contentType,
    });

    return { url: signedPath(token), headers: { 'Content-Type': request.contentType } };
  },
  async downloadUrl(key, request) {
    return signedPath(
      signGrant({
        op: 'get',
        key,
        exp: expiry(request.expiresIn),
        name: request.name,
        contentType: request.contentType,
        inline: request.inline,
      }),
    );
  },
};
