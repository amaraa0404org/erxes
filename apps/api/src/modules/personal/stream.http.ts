import { Router } from 'express';
import { fail } from '~/http/errors';
import { sha256 } from '~/lib/crypto';
import { logger } from '~/logger';
import type { LiveSignal } from '~/modules/live/hub';
import { type EndReason, streamsOf } from '~/modules/live/listen';
import { openStream } from '~/modules/live/openStream';
import { livingSessions, type Session } from '~/modules/live/sessions';
import type { Listener, Listening, Stream } from '~/modules/live/stream';
import { openMembersOf } from './openMembers';
import type { Person } from './session';

const log = logger.child({ component: 'live' });

/** By workspace, who the person is there. */
type Members = Map<string, string>;

const same = (a: Members, b: Members) =>
  a.size === b.size && [...a].every(([orgId, userId]) => b.get(orgId) === userId);

/** A person who listens. It keeps nothing of the request: a stream outlives it by hours. */
class PersonListener implements Listener, Session, Pick<Person, 'email' | 'method'> {
  readonly accountId: string;
  readonly sessionId: string;
  readonly endsAt: Date;
  readonly email: string;
  readonly method: string | null;
  readonly key: string;
  private readonly emailHash: string;
  private members: Members = new Map();

  constructor({ accountId, sessionId, endsAt, email, method }: Person) {
    this.accountId = accountId;
    this.sessionId = sessionId;
    this.endsAt = endsAt;
    this.email = email;
    this.method = method;
    this.key = `person:${accountId}`;
    this.emailHash = sha256(email);
  }

  /** Takes who they are now; whether that changed. */
  learn(members: Members = new Map()) {
    const isNew = !same(this.members, members);

    this.members = members;

    return isNew;
  }

  async reread() {
    this.learn((await openMembersOf([this])).get(this));
  }

  onSignal(signal: LiveSignal, tell: Listening, isPast = false) {
    if (signal.k === 'topic') {
      const member = this.members.get(signal.o);

      if (signal.t === 'inbox' && member && signal.u?.includes(member)) tell.changed('inbox');

      return;
    }

    if (signal.k !== 'person' || (signal.a !== this.accountId && signal.e !== this.emailHash))
      return;

    if (signal.t === 'invitations' || isPast) tell.changed(signal.t);

    if (signal.t === 'workspaces')
      // Told once this stream knows them too, so their first notifications aren't missed.
      this.reread().then(
        () => tell.changed('workspaces'),
        (error: unknown) =>
          log.warn({ err: error, accountId: this.accountId }, 'could not read their workspaces'),
      );
  }
}

const recheck = async (streams: Stream<PersonListener>[]) => {
  const listeners = streams.map(({ listener }) => listener);

  const [living, members] = await Promise.all([
    livingSessions(listeners),
    openMembersOf(listeners),
  ]);

  const ends = new Map<Stream<PersonListener>, EndReason>();

  for (const stream of streams) {
    const { listener } = stream;

    if (!living.has(listener.sessionId)) ends.set(stream, 'session-ended');
    else if (listener.learn(members.get(listener))) stream.changed('workspaces');
  }

  return ends;
};

const personStreams = streamsOf(recheck);

/**
 * `GET /core/v1/personal/stream`: what changes for the signed-in person (`openStream`): `inbox`
 * when their notifications do in any workspace they can open now, `invitations` when one to them
 * is made, changed, withdrawn or answered, and `workspaces` when those they can open do. A
 * workspace they lose goes silent at once, or within a minute when its own rules shut them out.
 */
export const personStreamRouter = Router();

personStreamRouter.get('/personal/stream', async (req, res) => {
  if (!req.personal) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const listener = new PersonListener(req.personal);

  await listener.reread();
  openStream(req, res, personStreams, listener);
});
