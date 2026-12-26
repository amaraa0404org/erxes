import { AVATAR_CONTENT_TYPES } from '@erxes/core-db/enums';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { personOfCookie } from '~/http/accountSession';
import { notFound } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { AVATAR_PREFIX, PICTURE } from '../personal/avatarAddress';
import { keep } from './onceRows';

const PATH = '/picture';

/**
 * Where a person's own picture is, for the pages here and the sites that sign them in: at this
 * server, which knows their browser everywhere. One from another service stays where it is.
 */
export const pictureOf = (accountId: string, avatarUrl: string | null) =>
  avatarUrl?.startsWith(AVATAR_PREFIX)
    ? `${config.app.url}${PATH}/${accountId}${new URL(avatarUrl, config.app.url).search}`
    : avatarUrl;

const Type = z.enum(AVATAR_CONTENT_TYPES);

/** The picture from erxes, which keeps it: with a word only this server can leave there, used once. */
const fetchPicture = async (accountId: string) => {
  const once = await keep(PICTURE, accountId, 60);

  const answer = await fetch(
    `${config.signInServer.home}${AVATAR_PREFIX}${accountId}?once=${once}`,
    { signal: AbortSignal.timeout(10_000) },
  ).catch(() => null);

  const type = Type.safeParse(answer?.headers.get('content-type')).data;

  return answer?.ok && type ? { type, bytes: Buffer.from(await answer.arrayBuffer()) } : null;
};

const count = personLimit('picture', [{ windowSeconds: 60, max: 60 }]);

/** The picture of whoever this browser is signed in as; anybody else's isn't here. */
export const pictureRouter = Router();

pictureRouter.get(`${PATH}/:accountId`, async (req, res) => {
  const person = await personOfCookie(req);

  if (person?.accountId !== req.params.accountId) throw notFound('Picture');

  await count(person.accountId);

  const picture = await fetchPicture(person.accountId);

  if (!picture) throw notFound('Picture');

  res.set({
    'Cache-Control': 'private, max-age=300',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Content-Type': picture.type,
  });
  res.send(picture.bytes);
});
