import { emailRamps } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { loggedEmails } from '~/modules/email/email';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { useTwoOrgs } from './support';

const CHANGED = { status: 409, code: 'WORKSPACE_CHANGED' };

const Failed = z.object({ code: z.string() });

/** What came of changes somebody asked for at the same moment. */
const atOnce = async (...changes: Promise<void>[]) => {
  const came = changes.map((change) =>
    change.then(
      () => 'done',
      (error: unknown) => Failed.parse(error).code,
    ),
  );

  return (await Promise.all(came)).toSorted();
};

/** The emails that went out. */
const told = async () => {
  await settle();

  return loggedEmails.map(({ subject }) => subject);
};

/** Two people who run the server look at the same workspace. */
describe('a workspace two people change at once', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  beforeEach(async () => {
    await settle();
    loggedEmails.length = 0;
  });

  it('is closed by one of them, for one reason, with one email', async () => {
    const { org } = t.ids;

    const close = (reason: string) =>
      allWorkspaces.setStatus(org, 'suspended', { reason, was: 'active' });

    expect(await atOnce(close('Unpaid since May'), close('Sent spam'))).toEqual([
      'WORKSPACE_CHANGED',
      'done',
    ]);
    expect(await told()).toEqual(['Acme is closed']);

    // The same reason again changes nothing either, and says so.
    const { closedReason } = (await allWorkspaces.get(org)) ?? {};

    await expect(close(closedReason ?? '')).rejects.toMatchObject(CHANGED);
    expect(await allWorkspaces.get(org)).toMatchObject({ status: 'suspended', closedReason });
  });

  it('is not opened when it was deleted meanwhile, nor deleted when it was opened', async () => {
    const { org } = t.ids;

    await expect(
      allWorkspaces.remove(org, { now: false, reason: 'Sent spam', was: 'active' }),
    ).rejects.toMatchObject(CHANGED);
    await allWorkspaces.remove(org, { now: false, reason: 'Sent spam', was: 'closed' });
    await expect(allWorkspaces.setStatus(org, 'active', { was: 'closed' })).rejects.toMatchObject({
      code: 'WORKSPACE_DELETED',
    });
    await expect(
      allWorkspaces.remove(org, { now: false, reason: 'Another reason', was: 'closed' }),
    ).rejects.toMatchObject(CHANGED);
    expect(await allWorkspaces.get(org)).toMatchObject({ deletedReason: 'Sent spam' });
    expect(await told()).toEqual(['Acme was deleted']);
  });

  it('is restored once and opened once', async () => {
    const { org } = t.ids;

    expect(await atOnce(allWorkspaces.restore(org), allWorkspaces.restore(org))).toEqual([
      'WORKSPACE_CHANGED',
      'done',
    ]);

    const open = () => allWorkspaces.setStatus(org, 'active', { was: 'closed' });

    expect(await atOnce(open(), open())).toEqual(['WORKSPACE_CHANGED', 'done']);
    expect((await told()).toSorted()).toEqual(['Acme is open again', 'Acme was restored']);
  });

  it('has its emails let go once, a step down and not two', async () => {
    const { org } = t.ids;

    await adminDb()
      .insert(emailRamps)
      .values({ orgId: org, tier: 3, haltedAt: new Date() })
      .onConflictDoUpdate({ target: emailRamps.orgId, set: { tier: 3, haltedAt: new Date() } });

    const resume = () => allWorkspaces.resumeEmails(org, { reason: 'They cleaned the list' });

    expect(await atOnce(resume(), resume())).toEqual(['WORKSPACE_CHANGED', 'done']);
    expect(
      await adminDb().select().from(emailRamps).where(eq(emailRamps.orgId, org)),
    ).toMatchObject([{ tier: 2, haltedAt: null }]);
  });
});
