import { Router } from 'express';
import { sessionLives } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { sha256 } from '~/lib/crypto';
import { openEvents } from '~/modules/live/openEvents';
import { openNow } from './openNow';
import type { Person } from './session';

/** Who the person is in each workspace their session opens now. */
const membersOf = async (person: Person) =>
  new Map((await openNow(person)).map(({ orgId, userId }) => [orgId, userId]));

const same = (a: Map<string, string>, b: Map<string, string>) =>
  a.size === b.size && [...a].every(([orgId, userId]) => b.get(orgId) === userId);

/**
 * `GET /core/v1/personal/stream`: what changes for the signed-in person (`openEvents`): `inbox`
 * when their notifications do in any workspace they can open now, `invitations` when one to them
 * is made, changed, withdrawn or answered, and `workspaces` when those they can open do. A
 * workspace they lose goes silent at once, or within a minute when its own rules shut them out.
 */
export const personStreamRouter = Router();

personStreamRouter.get('/personal/stream', async (req, res) => {
  const person = req.personal;

  if (!person) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const email = sha256(person.email);
  let members = await membersOf(person);

  /** Reads their workspaces again; whether they changed. */
  const reread = async () => {
    const before = members;

    members = await membersOf(person);

    return !same(before, members);
  };

  openEvents(req, res, {
    key: `person:${person.accountId}`,
    onSignal: (signal, tell) => {
      if (signal.k === 'topic') {
        const member = members.get(signal.o);

        if (signal.t === 'inbox' && member && signal.u?.includes(member)) tell.changed('inbox');

        return;
      }

      // One of theirs closed. One that opens they get within a minute (`endReason`).
      const closed = signal.k === 'standing' && members.has(signal.o);

      if (
        !closed &&
        (signal.k !== 'person' || (signal.a !== person.accountId && signal.e !== email))
      )
        return;

      if (signal.k === 'person' && signal.t === 'invitations') tell.changed('invitations');
      else
        // Told once this stream knows them too, so their first notifications aren't missed.
        reread().then(
          () => tell.changed('workspaces'),
          (error: unknown) =>
            req.log.warn({ err: error }, 'live stream: could not read their workspaces'),
        );
    },
    endReason: async (tell) => {
      if (!(await sessionLives(person))) return 'session-ended';

      if (await reread()) tell.changed('workspaces');

      return null;
    },
  });
});
