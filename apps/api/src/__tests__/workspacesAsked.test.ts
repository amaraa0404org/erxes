import {
  accountMembers,
  accounts,
  emailDeliveries,
  emailRamps,
  files,
  newId,
  organizations,
  pluginInstallations,
} from '@erxes/core-db';
import type { WorkspaceSearch } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { setUpHr } from './hrPlugin';
import { useTwoOrgs } from './support';

const DAY = 24 * 3600 * 1000;
const START = Date.parse('2026-01-01T00:00:00.123Z');

const usedAt = (orgId: string, lastUsedAt: Date | null) =>
  adminDb().update(organizations).set({ lastUsedAt }).where(eq(organizations.id, orgId));

const lastUse = async (orgId: string) => (await allWorkspaces.get(orgId))?.lastUsedAt ?? null;

const stored = (orgId: string, storage: 'local' | 'bucket', size: number) => ({
  id: newId(),
  orgId,
  key: newId(),
  name: 'a.txt',
  contentType: 'text/plain',
  size,
  storage,
  actorType: 'system' as const,
});

/** Every page of a search, `limit` at a time. */
const walked = async (query: WorkspaceSearch, after: string | null = null): Promise<string[]> => {
  const { rows, next } = await allWorkspaces.list({ ...query, after });
  const names = rows.map(({ name }) => name);

  return next ? [...names, ...(await walked(query, next))] : names;
};

/** What whoever runs the server asks about its workspaces, through an extension. */
describe('workspaces, asked about', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const called = async (headers: Record<string, string>, user = t.ids.owner, org = t.ids.org) => {
    const response = await fetch(t.url('/core/v1/auth/me'), {
      headers: { ...t.headers(await t.token(user, org)), ...headers },
    });

    expect(response.status).toBe(200);
  };

  afterEach(() => {
    vi.useRealTimers();
    config.email.managed = false;
    config.files.maxTotalMb = undefined;
  });

  it('notes that a member uses one, from the tab they are in and once an hour', async () => {
    const front = { 'x-erxes-front': '1' };

    // A tab left open asks too, and a plugin works by itself.
    await called({});
    await t
      .hr()
      .emails.pacing()
      .catch(() => undefined);
    expect(await lastUse(t.ids.org)).toBeNull();

    await called(front, t.ids.member);
    await vi.waitFor(async () => expect(await lastUse(t.ids.org)).not.toBeNull());
    expect(await lastUse(t.ids.otherOrg)).toBeNull();

    // Again within the hour: nothing is written.
    await usedAt(t.ids.org, null);
    await called(front);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await lastUse(t.ids.org)).toBeNull();
  });

  it('notes it again soon when it wasn’t written, as while it was closed', async () => {
    const front = { 'x-erxes-front': '1' };
    const org = t.ids.otherOrg;

    const open = async () =>
      fetch(t.url('/core/v1/auth/me'), {
        headers: { ...t.headers(await t.token(t.ids.otherOwner, org)), ...front },
      });

    await allWorkspaces.setStatus(org, 'suspended', { reason: 'Unpaid' });
    await open();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await allWorkspaces.setStatus(org, 'active');
    expect(await lastUse(org)).toBeNull();

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 });
    await open();
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await lastUse(org)).not.toBeNull());
  });

  it('goes through all of them in each order, none twice', async () => {
    // Five at the same moment, two nobody used.
    const made = await Promise.all(
      Array.from({ length: 9 }, async (_, index) => {
        const { orgId } = await allWorkspaces.create({
          name: `Shop ${index}`,
          owner: { email: `o${index}@shop.test` },
        });

        await adminDb()
          .update(organizations)
          .set({
            createdAt: new Date(START + index * DAY),
            lastUsedAt: index < 2 ? null : new Date(START - Math.max(0, index - 6) * DAY),
          })
          .where(eq(organizations.id, orgId));

        return { orgId, name: `Shop ${index}` };
      }),
    );

    const among = { search: 'shop ', limit: 2 };
    const byName = made.map(({ name }) => name);

    expect(await walked(among)).toEqual(byName);
    expect(await walked({ ...among, order: 'new' })).toEqual(byName.toReversed());

    const used = await walked({ ...among, order: 'used' });

    expect(used.toSorted()).toEqual(byName);
    expect(used.slice(5, 7)).toEqual(['Shop 7', 'Shop 8']);
    expect(used.slice(7).toSorted()).toEqual(['Shop 0', 'Shop 1']);

    // Opened between two pages: it moves to the front, and nobody behind it is passed over.
    const first = await allWorkspaces.list({ ...among, order: 'used', limit: 6 });
    const last = first.rows.at(-1);

    await usedAt(last?.orgId ?? '', new Date());

    const rest = await walked({ ...among, order: 'used' }, first.next);

    expect([...first.rows.map(({ name }) => name), ...rest].toSorted()).toEqual(byName);

    const ids = made.slice(3, 5).map(({ orgId }) => orgId);

    expect((await allWorkspaces.list({ ids })).rows.map(({ name }) => name)).toEqual([
      'Shop 3',
      'Shop 4',
    ]);
    expect((await allWorkspaces.list({ ids: [] })).rows).toEqual([]);
  });

  it('counts them, and names those whose emails stopped', async () => {
    const now = Date.now();
    const since = { createdSince: new Date(now - DAY), usedSince: new Date(now - DAY) };

    await usedAt(t.ids.org, new Date());
    await adminDb()
      .update(emailRamps)
      .set({ haltedAt: null })
      .where(eq(emailRamps.orgId, t.ids.org));

    const before = await allWorkspaces.totals(since);

    const { orgId } = await allWorkspaces.create({
      name: 'New one',
      owner: { email: 'new@one.test' },
    });

    await adminDb()
      .insert(emailRamps)
      .values({ orgId, tier: 0, haltedAt: new Date(now - DAY) });

    expect(await allWorkspaces.totals(since)).toEqual({
      ...before,
      active: before.active + 1,
      created: before.created + 1,
      people: before.people + 1,
      emailsHalted: [{ orgId, name: 'New one', since: new Date(now - DAY).toISOString() }],
    });

    // One that is closed isn't counted, nor what waits in it.
    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Spam' });
    expect(await allWorkspaces.totals(since)).toEqual(before);
  });

  it('says why something doesn’t work in one', async () => {
    config.email.managed = true;
    config.files.maxTotalMb = 5;
    await setUpHr(t);

    await adminDb()
      .insert(files)
      .values([
        stored(t.ids.org, 'local', 700),
        stored(t.ids.org, 'bucket', 90_000),
        stored(t.ids.otherOrg, 'local', 1),
      ]);

    const [account] = await adminDb()
      .select({ id: accountMembers.accountId })
      .from(accountMembers)
      .where(eq(accountMembers.userId, t.ids.owner));

    if (account) {
      await adminDb().update(accounts).set({ language: 'mn' }).where(eq(accounts.id, account.id));
    }

    const halted = new Date(Date.now() - DAY);

    await adminDb()
      .insert(emailRamps)
      .values({ orgId: t.ids.org, tier: 0, haltedAt: halted })
      .onConflictDoUpdate({ target: emailRamps.orgId, set: { haltedAt: halted, tier: 0 } });
    await adminDb()
      .insert(emailDeliveries)
      .values(
        (['sent', 'bounced', 'complained', 'sent'] as const).map((status) => ({
          id: newId(),
          orgId: t.ids.org,
          to: 'a@mail.mn',
          subject: 'Hi',
          source: 'broadcast' as const,
          status,
          createdAt: new Date(halted.getTime() - DAY),
        })),
      );

    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({ storage: 700 });

    const details = await allWorkspaces.details(t.ids.org);

    expect(details).toMatchObject({
      owners: [{ email: 'owner@acme.mn', language: account ? 'mn' : 'en' }],
      storageLimit: 5 * 1024 * 1024,
      emails: {
        limit: 500,
        halted: { since: halted.toISOString(), sent: 4, bounced: 1, complained: 1 },
        // Only who manages integrations is told that they go out again.
        readers: [{ email: 'owner@acme.mn', language: account ? 'mn' : 'en' }],
      },
      plugins: [{ name: 'hr', publisher: null, access: 'full', stopped: null }],
    });

    const turnedOff = async (statusReason: string | null) => {
      await adminDb()
        .update(pluginInstallations)
        .set({ status: 'disabled', statusReason })
        .where(eq(pluginInstallations.orgId, t.ids.org));

      return (await allWorkspaces.details(t.ids.org))?.plugins;
    };

    expect(await turnedOff('Suspended: 200 deletions in a few minutes')).toMatchObject([
      { name: 'hr', access: 'off', stopped: 'Suspended: 200 deletions in a few minutes' },
    ]);
    // Not paid for: nobody stopped it.
    expect(await turnedOff('Not in your plan')).toMatchObject([
      { name: 'hr', access: 'off', stopped: null },
    ]);
    // Its own admin turned it off: nothing is wrong.
    expect(await turnedOff(null)).toEqual([]);
    expect(await allWorkspaces.details('nobody')).toBeNull();
  });

  it('lets halted emails go out again, which its own admins can’t with managed email', async () => {
    config.email.managed = true;

    expect(await t.owner().emails.limits()).toMatchObject({ canResume: false });
    await expect(t.owner().emails.resumeSending({ reason: 'Cleaned' })).rejects.toMatchObject({
      code: 'NOT_IN_PLAN',
    });
    expect((await allWorkspaces.details(t.ids.org))?.emails.halted).not.toBeNull();

    await allWorkspaces.resumeEmails(t.ids.org, { reason: 'They cleaned the list' });
    expect((await allWorkspaces.details(t.ids.org))?.emails.halted).toBeNull();

    const { data } = await t.owner().audit.list({ action: 'email.sending_resumed' });

    expect(data).toMatchObject([
      { actorType: 'system', metadata: { reason: 'They cleaned the list' } },
    ]);
    await expect(allWorkspaces.resumeEmails('nobody', { reason: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
