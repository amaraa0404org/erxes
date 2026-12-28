import { integrationSubscriptions, withOrg, withSystem } from '@erxes/core-db';
import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import { and, eq, gt, sql } from 'drizzle-orm';
import { logger } from '~/logger';
import { openOrg } from '~/modules/plans/standing';
import { publishReceived } from './appHooks.http';
import { HOOK_CHANNEL } from './apps';
import { discord } from './apps/discord';
import { keys } from './apps/discordApi';
import type { DiscordTarget, ListeningTarget } from './discordSessions';
import { connectionKeys, subscriptionState } from './subscriptionState';

const log = logger.child({ component: 'discord-gateway' });

/** Publishes a message for each subscription the bot serves; another server may do so too. */
export const publishDiscord = (targets: DiscordTarget[], event: AppEvent) =>
  Promise.all(
    targets.map((target) =>
      withOrg(target.orgId, async (tx) => {
        const state = await subscriptionState(tx, target.subscriptionId);

        if (state) await publishReceived(tx, state, [event]);
      }).catch((error: unknown) => {
        log.error(
          { err: error, subscriptionId: target.subscriptionId },
          'discord gateway: message not published',
        );
      }),
    ),
  );

/** Each Discord connection something listens on (a chat bridge, an automation), with its token. */
export const loadDiscordTargets = async (): Promise<ListeningTarget[]> => {
  const rows = await withSystem('discord gateway subscriptions', (tx) =>
    tx
      .select({
        orgId: integrationSubscriptions.orgId,
        subscriptionId: integrationSubscriptions.id,
        connectionId: integrationSubscriptions.connectionId,
      })
      .from(integrationSubscriptions)
      .where(
        and(
          eq(integrationSubscriptions.app, discord.key),
          eq(integrationSubscriptions.channel, HOOK_CHANNEL),
          eq(integrationSubscriptions.status, 'listening'),
          gt(sql`cardinality(${integrationSubscriptions.triggers})`, 0),
          openOrg(integrationSubscriptions),
        ),
      ),
  );

  const loaded = await Promise.all(
    rows.map(async ({ orgId, subscriptionId, connectionId }) => {
      try {
        const opened = await withOrg(orgId, (tx) => connectionKeys(tx, discord, connectionId));

        return { orgId, subscriptionId, token: keys.parse(opened).botToken };
      } catch (error) {
        log.warn({ err: error, subscriptionId }, 'discord gateway: skipped');

        return null;
      }
    }),
  );

  return loaded.flatMap((row) => (row ? [row] : []));
};
