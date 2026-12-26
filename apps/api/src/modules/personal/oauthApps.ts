import { newId, withSystem } from '@erxes/core-db';
import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { requestInfo } from '~/http/requestContext';
import { APPS_SQL, END_APP_SQL } from './appsSql';
import type { Person } from './session';

/** The function of a sign-in server, or the statement it is made of. */
const either = (called: SQL, statement: SQL) => (config.signInServer.home ? called : statement);

const App = z.object({
  family_id: z.string(),
  client_id: z.string(),
  workspace: z.string(),
  name: z.string().nullable(),
  created_at: z.coerce.date(),
});

/** An app that registered nowhere is known by its address. */
const hostOf = (clientId: string) => URL.parse(clientId)?.hostname || clientId;

/** Every connection an app has in the person's name, whichever workspace it works in. */
export const listAuthorizedApps = async ({ accountId }: Person) => {
  const { rows } = await withSystem('apps a person let in', (tx) =>
    tx.execute(
      either(
        sql`select * from core_sign_in_apps(${accountId})`,
        sql`with person as (select ${accountId}::text as account_id) ${sql.raw(APPS_SQL)}`,
      ),
    ),
  );

  return z
    .array(App)
    .parse(rows)
    .map(({ family_id, client_id, workspace, name, created_at }) => ({
      familyId: family_id,
      name: name ?? hostOf(client_id),
      workspace,
      createdAt: created_at,
    }))
    .toSorted((one, other) => other.createdAt.getTime() - one.createdAt.getTime());
};

/** Ends a connection of the person's. 404 NOT_FOUND for anybody else's, or one that ended. */
export const revokeAuthorizedApp = async ({ accountId }: Person, familyId: string) => {
  const { ip, userAgent } = requestInfo();
  const logId = newId();

  const { rows } = await withSystem('end an app a person let in', (tx) =>
    tx.execute(
      either(
        sql`select * from core_sign_in_end_app(${accountId}, ${familyId}, ${logId}, ${ip}, ${userAgent})`,
        sql`with person as (
          select ${accountId}::text as account_id, ${familyId}::text as family_id,
            ${logId}::text as log_id, ${ip}::text as ip, ${userAgent}::text as user_agent
        ), ${sql.raw(END_APP_SQL)}`,
      ),
    ),
  );

  if (!rows.length) throw fail('NOT_FOUND', 'That app is not connected');
};
