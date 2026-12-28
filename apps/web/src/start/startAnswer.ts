import type { StartAnswer } from '@erxes/core-contract';
import { orpc, readStart } from '@erxes/core-contract/client';
import type { QueryClient } from '@tanstack/react-query';
import { knowUntil } from '~/lib/live';
import { isSignedOut } from '~/modules/auth/session';
import type { AskedStart } from './askForStart';

type PluginSession = NonNullable<StartAnswer['pluginSession']>;

/** The open plugin's first session, until its page takes it. */
const sessions = new Map<string, PluginSession>();

/** The start's session for `plugin`, once: the next ones come from core. */
export const takeStartSession = (plugin: string) => {
  const session = sessions.get(plugin);

  sessions.delete(plugin);

  return session;
};

/** The answer's parts; none when it failed, so that each is asked for by itself. */
const partsOf = async ({ answer }: AskedStart): Promise<StartAnswer> => {
  try {
    return await readStart(answer);
  } catch (error) {
    if (isSignedOut(error)) throw error;

    return {};
  }
};

/**
 * Starts the app with what the page's head asked core for: each part goes where its own call's
 * answer would, before the session is there and anything that reads one shows. Kept in memory only.
 */
export const beginWithStart = (client: QueryClient) => {
  const asked = window.erxesStart;

  if (!asked) return;

  delete window.erxesStart;

  const readSession = async () => {
    const parts = await partsOf(asked);

    if (parts.at) knowUntil(parts.at);

    client.setQueryData(orpc.workspaces.list.queryKey(), parts.workspaces);
    client.setQueryData(orpc.personal.get.queryKey(), parts.person);
    client.setQueryData(orpc.plugins.list.queryKey(), parts.plugins);
    client.setQueryData(orpc.saas.plan.queryKey(), parts.plan);
    client.setQueryData(orpc.license.status.queryKey(), parts.license);
    client.setQueryData(orpc.extensions.slots.queryKey(), parts.slots);
    client.setQueryData(orpc.favorites.list.queryKey(), parts.favorites);
    client.setQueryData(orpc.supportAccess.settings.queryKey(), parts.supportAccess);
    client.setQueryData(orpc.views.list.queryKey({ input: {} }), parts.views);

    if (asked.page && parts.pluginSession) sessions.set(asked.page, parts.pluginSession);

    return parts.me ?? orpc.auth.me.call();
  };

  client
    .query({ ...orpc.auth.me.queryOptions({ retry: false }), queryFn: readSession })
    // The app shows it: its session query has the same error.
    .catch(() => undefined);
};
