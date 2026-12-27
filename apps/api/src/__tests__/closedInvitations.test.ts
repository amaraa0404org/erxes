import { describe, expect, it } from 'vite-plus/test';
import { loggedEmails } from '~/modules/email/email';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { passWhileClosed } from './closing.fixture';
import { useTestDatabase } from './db';
import { useOwners } from './ownDeletion.fixture';
import { signUp } from './people';
import { settle } from './settle';

const PAUSED = { status: 503, code: 'WORKSPACE_PAUSED' };

describe('an invitation to a paused workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t, who, nara } = useOwners();

  /** Eve is invited to Nara's workspace, which is paused before they answer. */
  const invited = async () => {
    const { orgId, inOrg } = await nara();
    const eve = t.server.browser();

    await signUp(eve.api, { email: who.eve, fullName: 'Eve' });
    await inOrg(orgId).users.invite({ email: who.eve });
    await settle();

    const text = loggedEmails.findLast(({ to }) => to === who.eve)?.text ?? '';
    const token = decodeURIComponent(/token=(\S+)/.exec(text)?.[1] ?? '');

    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Unpaid' });

    return { orgId, eve: eve.api, token };
  };

  it('can’t be accepted, by its link or without it', async () => {
    const { orgId, eve, token } = await invited();

    await expect(t.server.client().auth.invitation({ token })).rejects.toMatchObject(PAUSED);
    await expect(eve.personal.join({ token })).rejects.toMatchObject(PAUSED);
    expect(await eve.personal.invitations({})).toEqual([]);
    await expect(eve.personal.acceptInvitation({ organizationId: orgId })).rejects.toMatchObject(
      PAUSED,
    );
  });

  it('gets the time back, so it is as good as before once it is open', async () => {
    const { orgId, eve, token } = await invited();

    // Longer than an invitation lasts.
    await passWhileClosed(orgId, 10 * 24);
    await expect(eve.personal.join({ token })).rejects.toMatchObject(PAUSED);

    // Deleted for a while too: that time counts once.
    await allWorkspaces.remove(orgId);
    await allWorkspaces.restore(orgId);
    await allWorkspaces.setStatus(orgId, 'active');

    const [invitation] = await eve.personal.invitations({});
    const days = (Date.parse(invitation?.expiresAt ?? '') - Date.now()) / 86_400_000;

    expect(days).toBeCloseTo(7, 1);
    await expect(eve.personal.join({ token })).resolves.toEqual({ orgId });
  });
});
