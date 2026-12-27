import {
  organizations,
  runAs,
  system,
  type Transaction,
  withOrg,
  withSystem,
  workspaceOverrides,
} from '@erxes/core-db';
import type { StorageOverride, StorageOverrideRow } from '@erxes/extension';
import { and, asc, eq, exists } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { notDeleted } from './live';
import { overrideInForce } from './serverRules';

const NewOverride = z.strictObject({
  limitMb: z.int32().min(100),
  reason: z.string().trim().min(3).max(500),
  expiresAt: z.iso
    .datetime({ offset: true })
    .refine((at) => Date.parse(at) > Date.now(), 'It ends in the past'),
  grantedBy: z.string().trim().min(1).max(200),
});

/** What the audit log keeps of one. */
const said = {
  limitMb: workspaceOverrides.storageLimitMb,
  reason: workspaceOverrides.reason,
  expiresAt: workspaceOverrides.expiresAt,
};

type Said = { limitMb: number; reason: string; expiresAt: Date } | undefined;

/** The workspace's override changed, in its audit log, as the server's console did it. */
const record = (tx: Transaction, orgId: string, name: string, [before, after]: [Said, Said]) =>
  runAs(system('server console'), () =>
    recordAudit(tx, {
      action: 'organization.storage_override_changed',
      targetType: 'organization',
      targetId: orgId,
      targetLabel: name,
      changes: {
        storageLimitMb: [before?.limitMb ?? null, after?.limitMb ?? null],
        expiresAt: [
          before?.expiresAt.toISOString() ?? null,
          after?.expiresAt.toISOString() ?? null,
        ],
        reason: [before?.reason ?? null, after?.reason ?? null],
      },
    }),
  );

/** The workspace's name, held until its change is saved; one waiting to be removed has none. */
const heldName = async (tx: Transaction, orgId: string) => {
  const [org] = await tx
    .select({ name: organizations.name })
    .from(organizations)
    .where(notDeleted)
    .for('no key update')
    .limit(1);

  if (!org) throw fail('NOT_FOUND', `No such workspace: ${orgId}`);

  return org.name;
};

/** Every override in force, the soonest to end first. */
export const listStorageOverrides = async (): Promise<StorageOverrideRow[]> => {
  const rows = await withSystem('storage overrides', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        subdomain: organizations.subdomain,
        ...said,
        grantedBy: workspaceOverrides.grantedBy,
      })
      .from(workspaceOverrides)
      .innerJoin(organizations, eq(organizations.id, workspaceOverrides.orgId))
      .where(and(overrideInForce, notDeleted))
      .orderBy(asc(workspaceOverrides.expiresAt), asc(organizations.id)),
  );

  return rows.map((row) => ({ ...row, expiresAt: row.expiresAt.toISOString() }));
};

/** More storage for one workspace until a day, in place of what it was allowed before. */
export const setStorageOverride = async (orgId: string, override: StorageOverride) => {
  const parsed = NewOverride.safeParse(override);

  if (!parsed.success) {
    throw fail('INVALID_INPUT', 'Say how much, until when and why', {
      issues: parsed.error.issues.map(({ path, message }) => ({ path: path.map(String), message })),
    });
  }

  const { limitMb, reason, grantedBy } = parsed.data;
  const expiresAt = new Date(parsed.data.expiresAt);

  await withOrg(orgId, async (tx) => {
    const name = await heldName(tx, orgId);
    const [before] = await tx.select(said).from(workspaceOverrides).limit(1);
    const values = { storageLimitMb: limitMb, reason, expiresAt, grantedBy };

    await tx
      .insert(workspaceOverrides)
      .values(values)
      .onConflictDoUpdate({
        target: workspaceOverrides.orgId,
        set: { ...values, updatedAt: new Date() },
      });
    await record(tx, orgId, name, [before, { limitMb, reason, expiresAt }]);
  });
};

/** Back to the rules everybody has. Nothing to do where there is no override. */
export const clearStorageOverride = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const name = await heldName(tx, orgId);

    // Named too: trusting row level security alone would clear everybody's the day that is off.
    const itsOwn = tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(organizations.id, orgId), eq(organizations.id, workspaceOverrides.orgId)));

    const [before] = await tx.delete(workspaceOverrides).where(exists(itsOwn)).returning(said);

    if (before) await record(tx, orgId, name, [before, undefined]);
  });
