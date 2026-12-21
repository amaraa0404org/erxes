import { accountEvents, withAccount } from '@erxes/core-db';
import type { ACCOUNT_EVENT_ACTIONS } from '@erxes/core-db/enums';
import { desc } from 'drizzle-orm';
import { requestInfo } from '~/http/requestContext';
import { recordAccountEvent } from '../profile/personalAccount';

const ACTIVITY_LIMIT = 25;

/** Records a personal account sign-in or security event with current HTTP IP and user-agent. */
export const recordPersonalEvent = (
  accountId: string,
  action: (typeof ACCOUNT_EVENT_ACTIONS)[number],
  extra: Record<string, unknown> = {},
) => {
  const { ip, userAgent } = requestInfo();

  return withAccount(accountId, (tx) =>
    recordAccountEvent(tx, accountId, action, null, {
      ...(ip ? { ip } : {}),
      ...(userAgent ? { userAgent } : {}),
      ...extra,
    }),
  );
};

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
    createdAt: row.createdAt,
  }));
};
