import { accountEvents, newId, type Transaction, withAccount } from '@erxes/core-db';
import type { ACCOUNT_EVENT_ACTIONS } from '@erxes/core-db/enums';
import { desc } from 'drizzle-orm';
import { requestInfo } from '~/http/requestContext';

const ACTIVITY_LIMIT = 25;

/** Records a change in the account's own log, with the request's address and browser: never the values. */
export const recordAccountEvent = (
  tx: Transaction,
  accountId: string,
  action: (typeof ACCOUNT_EVENT_ACTIONS)[number],
  metadata: Record<string, unknown> = {},
) => {
  const { ip, userAgent } = requestInfo();

  return tx.insert(accountEvents).values({
    id: newId(),
    accountId,
    action,
    metadata: { ...(ip ? { ip } : {}), ...(userAgent ? { userAgent } : {}), ...metadata },
  });
};

/** `recordAccountEvent` on its own, for a sign-in step that has no transaction of its own. */
export const recordPersonalEvent = (
  accountId: string,
  action: (typeof ACCOUNT_EVENT_ACTIONS)[number],
  metadata: Record<string, unknown> = {},
) => withAccount(accountId, (tx) => recordAccountEvent(tx, accountId, action, metadata));

const textField = (metadata: Record<string, unknown>, key: string) =>
  typeof metadata[key] === 'string' ? metadata[key] : null;

const fieldsOf = (metadata: Record<string, unknown>) =>
  Array.isArray(metadata.fields)
    ? metadata.fields.filter((value): value is string => typeof value === 'string')
    : undefined;

/** Returns the 25 most recent account sign-ins and security events for the signed-in person. */
export const listActivity = async (accountId: string) => {
  const rows = await withAccount(accountId, (tx) =>
    tx
      .select({
        id: accountEvents.id,
        action: accountEvents.action,
        metadata: accountEvents.metadata,
        createdAt: accountEvents.createdAt,
      })
      .from(accountEvents)
      .orderBy(desc(accountEvents.createdAt), desc(accountEvents.id))
      .limit(ACTIVITY_LIMIT),
  );

  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    ip: textField(row.metadata, 'ip'),
    userAgent: textField(row.metadata, 'userAgent'),
    method: textField(row.metadata, 'method'),
    fields: fieldsOf(row.metadata),
    workspace: textField(row.metadata, 'workspace'),
    createdAt: row.createdAt,
  }));
};
