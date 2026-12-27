import {
  accountMembers,
  accounts,
  accountSessions,
  migrationsFolder,
  newId,
  organizations,
  users,
} from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, dbError, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const JOINED = new Date('2026-03-01T08:00:00Z');
const SEEN = new Date('2026-05-02T08:00:00Z');

/** What it does with the rows, after the columns were added. */
const backfill = async () => {
  const file = await readFile(join(migrationsFolder(), '0238_host_tools.sql'), 'utf8');

  return sql.raw(file.split('--> statement-breakpoint').at(-1) ?? '');
};

const runAs = (role: string, statement: ReturnType<typeof sql.raw>) =>
  adminDb().transaction(async (tx) => {
    await tx.execute(sql`set local role ${sql.identifier(role)}`);
    await tx.execute(statement);

    return (await tx.execute(sql`select current_user as role`)).rows;
  });

const lastUse = async (orgId: string) => {
  const [org] = await adminDb().select().from(organizations).where(eq(organizations.id, orgId));

  return org?.lastUsedAt ?? null;
};

const mail = (id: string) => `${id.toLowerCase()}@mail.test`;

/** Somebody who came into these workspaces, and whose browser last asked erxes at `SEEN`. */
const personOf = async (...orgIds: string[]) => {
  const accountId = newId();
  const members = orgIds.map((orgId) => ({ id: newId(), orgId }));

  await adminDb()
    .insert(accounts)
    .values({ id: accountId, email: mail(accountId) });
  await adminDb()
    .insert(users)
    .values(members.map((member) => ({ ...member, email: mail(member.id), role: 'member' })));
  await adminDb()
    .insert(accountMembers)
    .values(
      members.map(({ id, orgId }) => ({
        orgId,
        accountId,
        userId: id,
        sessionVersion: 1,
        createdAt: JOINED,
      })),
    );
  await adminDb()
    .insert(accountSessions)
    .values({
      id: newId(),
      accountId,
      token: newId(),
      expiresAt: new Date('2027-01-01T00:00:00Z'),
      updatedAt: SEEN,
    });
};

const made = async (name: string) =>
  (await allWorkspaces.create({ name, owner: { email: `${newId()}@mail.test` } })).orgId;

describe('when workspaces were last used, before that was written down', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  /** A member adds a tag from this program. */
  const addTag = async (org: string, user: string, program: string) => {
    const response = await fetch(t.url('/core/v1/tags'), {
      method: 'POST',
      headers: {
        ...t.headers(await t.token(user, org)),
        'content-type': 'application/json',
        'user-agent': program,
      },
      body: JSON.stringify({ type: 'customer', name: newId() }),
    });

    expect(response.ok).toBe(true);
  };

  it('is the last that is known of a person there, and nothing where nobody came', async () => {
    const alone = await made('Of somebody who has only this one');
    const first = await made('Of somebody who has two');
    const second = await made('The other of the two');
    const untouched = await made('Made by the server');

    await personOf(alone);
    await personOf(first, second);
    await addTag(t.ids.org, t.ids.owner, BROWSER);
    await addTag(t.ids.otherOrg, t.ids.otherOwner, 'node');
    await adminDb().delete(accountMembers).where(eq(accountMembers.orgId, t.ids.otherOrg));
    await adminDb().update(organizations).set({ lastUsedAt: null });

    expect(await runAs(TEST_RUNTIME_ROLE, await backfill())).toEqual([{ role: TEST_RUNTIME_ROLE }]);

    const { rows } = await adminDb().execute(sql`
      select max(created_at) as at from core_audit_logs
      where org_id = ${t.ids.org} and actor_type = 'user'
    `);

    expect(rows.map(({ at }) => new Date(String(at)))).toEqual([await lastUse(t.ids.org)]);
    // A program with somebody's key is nobody at a screen.
    expect(await lastUse(t.ids.otherOrg)).toBeNull();
    expect(await lastUse(alone)).toEqual(SEEN);
    // Their session doesn't tell in which of the two they were: they came into both.
    expect([await lastUse(first), await lastUse(second)]).toEqual([JOINED, JOINED]);
    expect(await lastUse(untouched)).toBeNull();
  });

  it('stops a login that sees no workspace', async () => {
    expect(await dbError(runAs('erxes_core_keyed', await backfill()))).toContain(
      'SET ROLE erxes_core_system',
    );
  });
});
