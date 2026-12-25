import { config } from '~/config';
import { fail } from '~/http/errors';
import { httpOf, type CoreContext } from '~/orpc';

export type { Person } from '~/http/accountSession';

export const registrationOpen = () =>
  config.auth.multiOrg && config.auth.registration && config.setup.enabled;

/** The signed-in person of a `personal.*` call. */
export const personOf = (context: CoreContext) => {
  const person = httpOf(context).req.personal;

  if (!config.auth.multiOrg || !person) throw fail('UNAUTHORIZED', 'Sign in to continue');

  return person;
};
