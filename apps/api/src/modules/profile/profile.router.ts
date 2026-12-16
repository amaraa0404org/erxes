import { unscoped } from '~/orpc';
import { atHome, homeSessionOf } from '~/modules/workspaces/homeSession';
import { shareAccount, unshareAccount } from './accountMembers';
import { profileOf, updateProfile } from './profile.service';

/**
 * The person's own profile. Every procedure resolves it from the browser's session cookie, so
 * `X-Erxes-Org` changes only where the request is checked, never whose profile it is.
 */
export const profileRouter = {
  get: unscoped.profile.get.handler(({ context }) => profileOf(homeSessionOf(context))),
  update: unscoped.profile.update.handler(({ input, context }) =>
    updateProfile(homeSessionOf(context), input),
  ),
  share: unscoped.profile.share.handler(({ input, context }) =>
    profileOf(atHome(context), (me) => shareAccount(me, input.organizationId)),
  ),
  unshare: unscoped.profile.unshare.handler(({ input, context }) =>
    profileOf(atHome(context), (me) => unshareAccount(me, input.organizationId)),
  ),
};
