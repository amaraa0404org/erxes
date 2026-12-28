import { PLUGIN_SCOPES, connectionUseScope, pluginReadScope } from '@erxes/core-contract';
import type { plugins } from '@erxes/core-db';
import { textArray } from '@erxes/plugin-sdk/filter';
import { type SQL, sql } from 'drizzle-orm';

/** What plugins could always do. Without a manifest there is no path to answer on. */
const BEFORE_MANIFEST = PLUGIN_SCOPES.filter((scope) => scope !== 'public:answer');

/**
 * Scopes a plugin asks for: its manifest's, with each read of another plugin's API as
 * `reads:<permission>` and each integration whose connections it uses as `uses:<key>`, or
 * (before it sent one) what plugins could always do.
 */
export const requestedScopes = (row: Pick<typeof plugins.$inferSelect, 'manifest'>): string[] =>
  row.manifest
    ? [
        ...row.manifest.scopes,
        ...(row.manifest.pluginReads ?? []).flatMap((read) =>
          read.permissions.map(pluginReadScope),
        ),
        ...(row.manifest.connections ?? []).map((use) => connectionUseScope(use.integration)),
      ]
    : BEFORE_MANIFEST;

/** `requestedScopes()` of a manifest in SQL. */
export const scopesIn = (manifest: SQL) => sql<string[]>`case when ${manifest} ? 'scopes'
  then array(select jsonb_array_elements_text(${manifest} -> 'scopes'))
    || array(select ${pluginReadScope('')} || permission
      from jsonb_array_elements(coalesce(${manifest} -> 'pluginReads', '[]')) as entry,
        jsonb_array_elements_text(entry -> 'permissions') as permission)
    || array(select ${connectionUseScope('')} || (entry ->> 'integration')
      from jsonb_array_elements(coalesce(${manifest} -> 'connections', '[]')) as entry)
  else ${textArray(BEFORE_MANIFEST)} end`;

/** The sites a manifest names, in SQL. */
export const sitesIn = (manifest: SQL) =>
  sql<string[]>`array(select jsonb_array_elements_text(coalesce(${manifest} -> 'network', '[]')))`;
