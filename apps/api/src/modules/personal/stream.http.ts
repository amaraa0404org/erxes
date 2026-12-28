import { Router } from 'express';
import { fail } from '~/http/errors';
import { sha256 } from '~/lib/crypto';
import { openStream } from '~/modules/live/openStream';
import { openMembersOf } from './openMembers';

/**
 * `GET /core/v1/personal/stream`: what changes for the signed-in person (`openStream`): `inbox`
 * when their notifications do in any workspace they can open now, `invitations` when one to them
 * is made, changed, withdrawn or answered, and `workspaces` when those they can open do. A
 * workspace they lose goes silent at once, or within a minute when its own rules shut them out.
 */
export const personStreamRouter = Router();

personStreamRouter.get('/personal/stream', async (req, res) => {
  if (!req.personal) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const { accountId, sessionId, email } = req.personal;
  const [members = {}] = await openMembersOf([req.personal]);

  await openStream(req, res, {
    kind: 'person',
    accountId,
    sessionId,
    emailHash: sha256(email),
    members,
  });
});
