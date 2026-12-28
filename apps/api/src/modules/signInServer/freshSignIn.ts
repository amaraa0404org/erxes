import { z } from 'zod';
import type { Person } from '~/http/accountSession';
import { signJwt, verifyJwt } from '~/lib/signing';
import { mustProve } from '../personal/confirm';

/**
 * `prompt=login` and `max_age` of a request to sign in, as OpenID Connect means them: the site wants
 * proof of who is there that isn't older than it says. Confirming here is as good as signing in.
 */

const ASKED = { typ: 'erxes-fresh-sign-in+jwt', audience: 'erxes-sign-in' };

const Asked = z.object({ sub: z.string(), at: z.number() });

/** When they last proved who they are, on this browser. */
export const provenAt = ({ startedAt, confirmedAt }: Pick<Person, 'startedAt' | 'confirmedAt'>) =>
  confirmedAt !== null && confirmedAt > startedAt ? confirmedAt : startedAt;

interface Wanted {
  state: string;
  prompt?: 'login';
  max_age?: number;
  /** When this request was first seen here, signed: proof since then answers it. */
  since?: string;
}

/** When `since` says this very request came; null when it isn't one of ours, or is an old one. */
const cameAt = async ({ state, since }: Wanted) => {
  const asked = since ? await verifyJwt(since, Asked, ASKED).catch(() => null) : null;

  return asked?.sub === state ? asked.at : null;
};

/** The request with the time it came, when it asks for a fresh sign-in. */
export const withArrival = async <T extends Wanted>(wanted: T): Promise<T> => {
  if (!wanted.prompt && wanted.max_age === undefined) return wanted;

  if ((await cameAt(wanted)) !== null) return wanted;

  return {
    ...wanted,
    since: await signJwt(
      { at: Date.now() },
      { ...ASKED, subject: wanted.state, expiresInSeconds: 1800 },
    ),
  };
};

/** Whether the person at this browser proved who they are as lately as the site wants. */
export const isFreshEnough = async (wanted: Wanted, person: Person) => {
  if (!wanted.prompt && wanted.max_age === undefined) return true;

  // A password typed just now may be a stranger's until the code from their email was.
  if (mustProve(person)) return false;

  const proven = provenAt(person).getTime();
  const since = await cameAt(wanted);

  if (since !== null && proven >= since) return true;

  return !wanted.prompt && Date.now() - proven <= (wanted.max_age ?? 0) * 1000;
};
