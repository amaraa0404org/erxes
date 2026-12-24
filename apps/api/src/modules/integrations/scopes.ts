import type { IntegrationScope } from '@erxes/core-contract';
import { caller, type Db, integrationConnections } from '@erxes/core-db';
import type { Listing } from '@erxes/plugin-sdk/integrations';
import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { manages, uses } from './connectable';
import { ensureOffered, keyedOf } from './registry';

const ORG_ONLY: readonly IntegrationScope[] = ['org'];

/**
 * CORE_MULTI_ORG: an organisation's integrations hold its own connections only. A member's own
 * accounts belong in Profile, so the organisation never reaches, uses or makes a personal one.
 * Rows made before stay for the move to Profile; without the flag they work as before.
 */
export const organizationOnly = () => config.auth.multiOrg;

export const scopesOf = (integration: Listing) =>
  organizationOnly() ? ORG_ONLY : (integration.scopes ?? ORG_ONLY);

export const allowsPersonal = (integration: Listing) => scopesOf(integration).includes('personal');

const ownerColumn = integrationConnections.ownerId;

const own = (userId: string) => eq(ownerColumn, userId);

const personOf = () => {
  const who = caller();

  return who.type === 'user' && !who.key && !organizationOnly() ? who.userId : null;
};

/**
 * The connections the caller reaches: core's own work all of them, a member the organisation's
 * and their own, a key, a plugin or a customer only the organisation's. CORE_MULTI_ORG: everyone,
 * core's own work included, only the organisation's.
 */
const reachable = (): SQL | undefined =>
  caller().type === 'system' && !organizationOnly() ? undefined : pickable();

/** Orders the member's own connections before the organisation's. */
export const ownFirst = sql`${ownerColumn} is null`;

/** `where` on the connections the caller reaches. */
export const withinReach = (where?: SQL) => and(reachable(), where);

/**
 * The connections a pick by integration may land on: a member's own and the organisation's;
 * for anyone else, a key and core's own work included, only the organisation's.
 */
export const pickable = (): SQL | undefined => {
  const person = personOf();

  return person ? or(isNull(ownerColumn), own(person)) : isNull(ownerColumn);
};

/**
 * The integration's connections the caller may use: a member their own, and the organisation's
 * while their role manages it; a key the organisation's it opens or manages; anyone else only
 * the organisation's. CORE_MULTI_ORG: a member only the organisation's their role manages.
 */
export const usable = (integration: Listing): SQL | undefined => {
  const who = caller();

  if (who.type !== 'user') return isNull(ownerColumn);

  if (who.key) return uses(integration) ? isNull(ownerColumn) : sql`false`;

  if (organizationOnly()) return manages(integration) ? isNull(ownerColumn) : sql`false`;

  return manages(integration) ? pickable() : own(who.userId);
};

export const callerMayUse = (ownerId: string | null) => {
  const who = caller();

  if (organizationOnly()) return ownerId === null;

  return who.type !== 'user' || !who.key || ownerId === null;
};

/** The owner a new connection gets: the member for a personal one, none for the organisation's. */
export const ownerFor = (integration: Listing, scope: IntegrationScope) => {
  if (scope === 'personal' && organizationOnly()) {
    throw fail(
      'NOT_ALLOWED',
      `Connect your own ${integration.name} account in Profile › Integrations: this page connects it for the organisation`,
    );
  }

  if (!scopesOf(integration).includes(scope)) {
    throw fail(
      'NOT_ALLOWED',
      scope === 'personal'
        ? `${integration.name} connects for the whole organisation only`
        : `${integration.name} connects for one member only`,
    );
  }

  if (scope === 'personal') {
    const person = personOf();

    if (!person) throw fail('NOT_ALLOWED', 'A key connects for the organisation only');

    return person;
  }

  if (!manages(integration)) {
    throw fail('NOT_ALLOWED', "Your role doesn't allow this", {
      permission: integration.permission,
    });
  }

  return null;
};

/** The caller sees it in Settings: their role manages it, or a member may connect their own. */
export const listed = (integration: Listing) => manages(integration) || allowsPersonal(integration);

/** The integration, when the caller sees it in Settings or their key opens it. */
export const listable = (key: string) => {
  const integration = keyedOf(key);

  ensureOffered(integration);

  if (!listed(integration) && !uses(integration)) {
    throw fail('NOT_ALLOWED', "Your role doesn't allow this", {
      permission: integration.permission,
    });
  }

  return integration;
};

/** Refuses a change to a connection that is neither the member's own nor one their role manages. */
export const ensureEditable = (integration: Listing, row: { ownerId: string | null }) => {
  if (row.ownerId === null ? manages(integration) : row.ownerId === personOf()) return;

  throw fail('NOT_ALLOWED', "Your role doesn't allow this", { permission: integration.permission });
};

/**
 * The 409 for organisation work that names a member's personal connection under
 * CORE_MULTI_ORG: it never runs on their account, so an administrator connects the integration
 * for the organisation and picks that connection. Names the integration, never the account.
 */
const reconnectNeeded = (key: string) => {
  const { name } = keyedOf(key);

  return fail(
    'NOT_CONNECTED',
    `This uses a member's personal ${name} connection, which organisation work no longer uses. Connect ${name} for the organisation in Settings › Integrations and pick that connection`,
  );
};

/** CORE_MULTI_ORG: the ids among `ids` that name a member's personal connection. */
export const personalAmong = async (client: Db, ids: string[]) => {
  if (!organizationOnly() || ids.length === 0) return new Map<string, string>();

  const rows = await client
    .select({ id: integrationConnections.id, key: integrationConnections.key })
    .from(integrationConnections)
    .where(and(inArray(integrationConnections.id, ids), isNotNull(ownerColumn)));

  return new Map(rows.map((row) => [row.id, row.key]));
};

/** CORE_MULTI_ORG: refuses `id` when it names a member's personal connection (`reconnectNeeded`). */
export const ensureNotPersonal = async (client: Db, id: string | null | undefined) => {
  const key = id ? (await personalAmong(client, [id])).get(id) : undefined;

  if (key) throw reconnectNeeded(key);
};

/** CORE_MULTI_ORG: refuses to open a member's personal connection for any use or token refresh. */
export const ensureOrganizationRow = (row: { key: string; ownerId: string | null }) => {
  if (organizationOnly() && row.ownerId !== null) throw reconnectNeeded(row.key);
};
