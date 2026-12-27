import { seedLeadStages } from '~/modules/leads/leadStages.service';
import { seedUnitTypes } from '~/modules/units/unitTypes.service';
import type { Db, MemberRestrictions } from '@erxes/core-db';
import { assertTeam } from '~/modules/units/unitRows';
import { files, newId, organizations, requestOrgId, users, withSystem } from '@erxes/core-db';
import { CORE_API_PREFIX, currencyOfCountry } from '@erxes/core-contract';
import { and, eq, sql } from 'drizzle-orm';
import { fail, notFound } from '~/http/errors';
import { diffRows } from '~/lib/changes';
import { oneRow } from '~/lib/rows';
import { rescheduleAutomations } from '~/modules/automations/triggers';
import { rescheduleBroadcasts } from '~/modules/broadcasts/schedules.service';
import { carryRampDay } from '~/modules/email/ramp';
import { installPluginsForNewOrganization } from '~/modules/plugins/plugins.service';
import { seedRoles } from '~/modules/roles/roles.service';
import { countryOfZone, postgresKnowsZone, startingZone } from './zones';

const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

interface Region {
  country?: string;
  currency?: string;
}

/** The currency to keep: the one asked for, else the new country's, else the current one. */
const currencyFor = (input: Region, current: { country: string | null; currency: string }) =>
  input.currency ??
  (input.country && input.country !== current.country ? currencyOfCountry(input.country) : null) ??
  current.currency;

/** The scope's organisation (`withOrg`). */
export const getOrganization = async (client: Db) => {
  const [row] = await client.select().from(organizations).limit(1);

  if (!row) {
    throw notFound('Organization');
  }

  return row;
};

interface NewOrganization extends Region {
  /** Given when it is made for an id that exists elsewhere; new otherwise. */
  id?: string;
  subdomain: string;
  name: string;
  /** The creator's browser zone; it also says the country when none is given. */
  timezone?: string;
  owner: { email: string; fullName?: string; passwordHash?: string };
}

/** Creates an organisation with its first owner (active) inside `tx`. */
export const insertOrganization = async (tx: Db, input: NewOrganization) => {
  const subdomain = input.subdomain.trim().toLowerCase();

  if (!SUBDOMAIN.test(subdomain)) {
    throw fail('INVALID_SUBDOMAIN', 'Use letters, digits and dashes (1–63)');
  }

  const timezone = await startingZone(tx, input.timezone);
  const country = input.country ?? countryOfZone(timezone);

  const organization = oneRow(
    await tx
      .insert(organizations)
      .values({
        id: input.id ?? newId(),
        subdomain,
        name: input.name.trim(),
        country: country ?? null,
        currency: currencyFor(
          { country, currency: input.currency },
          { country: null, currency: 'USD' },
        ),
        timezone,
      })
      .returning(),
  );

  await seedRoles(tx, organization.id);
  await seedLeadStages(tx, organization.id);
  await seedUnitTypes(tx, organization.id);

  const owner = oneRow(
    await tx
      .insert(users)
      .values({
        id: newId(),
        orgId: organization.id,
        email: input.owner.email.trim().toLowerCase(),
        fullName: input.owner.fullName?.trim() || null,
        passwordHash: input.owner.passwordHash ?? null,
        role: 'owner',
        status: 'active',
      })
      .returning(),
  );

  await installPluginsForNewOrganization(tx, organization.id);

  return { organization, owner };
};

/** Creates an organisation with its first owner (bootstrap script, setup, tests). */
export const createOrganization = (input: NewOrganization) =>
  withSystem('create organization', (tx) => insertOrganization(tx, input));

/** A change to a zone Postgres lacks is refused. */
const assertKnownZone = async (tx: Db, timezone: string) => {
  if (await postgresKnowsZone(tx, timezone)) return;

  const message = 'a time zone like Asia/Ulaanbaatar or UTC';

  throw fail('INVALID_INPUT', message, { issues: [{ path: ['timezone'], message }] });
};

const PUBLIC_FILES = `${CORE_API_PREFIX}/files/public/`;

/** A logo is a picture of the organisation's own that anyone can open. */
const assertLogo = async (tx: Db, logoUrl: string) => {
  const [file] = await tx
    .select({ id: files.id })
    .from(files)
    .where(
      and(
        eq(sql`${PUBLIC_FILES}::text || ${files.id}`, logoUrl),
        eq(files.public, true),
        eq(files.status, 'ready'),
      ),
    )
    .limit(1);

  if (!file) throw fail('INVALID_REFERENCE', 'Upload the logo first', { field: 'logoUrl' });
};

/**
 * Renames the organisation or changes where it works. A new country without
 * a currency also takes that country's currency; products and invoices keep
 * the currency they were made in. A new time zone moves its scheduled and
 * date automations to the new clock.
 */
export const updateOrganization = async (
  tx: Db,
  input: Region & {
    name?: string;
    timezone?: string;
    currencies?: string[];
    /** null clears it. */
    phone?: string | null;
    email?: string | null;
    logoUrl?: string | null;
    memberRestrictions?: MemberRestrictions;
  },
) => {
  const before = await getOrganization(tx);

  if (input.memberRestrictions) {
    const { allBranchesUserIds, allDepartmentsUserIds } = input.memberRestrictions;

    await assertTeam(tx, 'memberRestrictions', [...allBranchesUserIds, ...allDepartmentsUserIds]);
  }

  if (input.logoUrl) await assertLogo(tx, input.logoUrl);

  const timezone = input.timezone ?? before.timezone;

  if (timezone !== before.timezone) await assertKnownZone(tx, timezone);

  const row = oneRow(
    await tx
      .update(organizations)
      .set({
        name: input.name ?? before.name,
        country: input.country ?? before.country,
        currency: currencyFor(input, before),
        currencies: input.currencies ?? before.currencies,
        timezone,
        phone: input.phone === undefined ? before.phone : input.phone,
        email: input.email === undefined ? before.email : input.email,
        logoUrl: input.logoUrl === undefined ? before.logoUrl : input.logoUrl,
        memberRestrictions: input.memberRestrictions ?? before.memberRestrictions,
        updatedAt: sql`now()`,
      })
      .where(eq(organizations.id, requestOrgId()))
      .returning(),
  );

  if (timezone !== before.timezone) {
    await rescheduleAutomations(tx, timezone);
    await rescheduleBroadcasts(tx, timezone);
    await carryRampDay(tx, before.timezone, timezone);
  }

  return { organization: row, changes: diffRows(before, row, ['settings']) };
};
