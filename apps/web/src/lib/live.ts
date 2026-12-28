import type { StreamTopic, StreamTyping } from '@erxes/core-contract';
import { type Query, type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { LiveClient, PERSON_STREAM, workspaceStream } from './liveClient';

/** The topics that refetch a query, by the stream they come on. */
type QueryTopics = { live?: readonly StreamTopic[]; person?: readonly StreamTopic[] };

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: QueryTopics;
  }
}

/** This tab's share of the browser's one live stream for its organisation (`LiveClient`). */
const live = new LiveClient(workspaceStream(workspaceOrgId));

/** Its share of the signed-in person's, whatever organisation the tab is in. */
const person = new LiveClient(PERSON_STREAM);

/** The page has just read everything, at `at` by core's clock: its streams go on from there. */
export const knowUntil = (at: number) => [live, person].forEach((stream) => stream.knowUntil(at));

const useMode = (stream: LiveClient) =>
  useSyncExternalStore(stream.subscribeMode, stream.getMode, stream.getMode);

/** `live` when changes are pushed; otherwise queries should poll. */
export const useLiveMode = () => useMode(live);

export const usePersonLiveMode = () => useMode(person);

const POLL_MS = 30_000;

export const liveOptions = (
  topics: readonly StreamTopic[],
  interval: number | false = POLL_MS,
) => ({
  meta: { live: topics },
  refetchInterval: () => (live.getMode() === 'live' ? false : interval),
});

/** `liveOptions` for what is the person's own: `inbox`, `invitations` and `workspaces`. */
export const personLiveOptions = (topics: readonly StreamTopic[]) => ({
  meta: { person: topics },
  refetchInterval: () => (person.getMode() === 'live' ? false : POLL_MS),
});

const refetch = (client: QueryClient, predicate: (query: Query) => boolean) =>
  void client.invalidateQueries({ predicate });

/**
 * Refetches the queries whose topics (`meta[kind]`) changed on `stream`, every query it feeds
 * after a reconnect, and starts their polling when it drops.
 */
const listen = (client: QueryClient, stream: LiveClient, kind: keyof QueryTopics) => {
  const isFed = (query: Query) => query.meta?.[kind] !== undefined;

  stream.start();

  const unsubscribe = stream.subscribe((message) => {
    if (message.event === 'typing') return;

    if (message.event === 'resync') {
      refetch(client, isFed);

      return;
    }

    const changed = new Set(message.data.topics);

    refetch(client, (query) => query.meta?.[kind]?.some((topic) => changed.has(topic)) ?? false);
  });

  const unsubscribeMode = stream.subscribeMode(() => {
    if (stream.getMode() === 'polling') refetch(client, isFed);
  });

  return () => {
    unsubscribe();
    unsubscribeMode();
    stream.stop();
  };
};

/** Keeps the signed-in app current. Mounted once, in the main layout. */
export const useLiveUpdates = () => {
  const client = useQueryClient();

  useEffect(() => listen(client, live, 'live'), [client]);
};

/**
 * Keeps what is the person's own current. Mounted once a page: with the notifications in a
 * workspace and on Profile, and by the pages where they pick or await a workspace. `on` is false
 * for a session without an account, which has no such stream.
 */
export const usePersonUpdates = (on = true) => {
  const client = useQueryClient();

  useEffect(() => (on ? listen(client, person, 'person') : undefined), [client, on]);
};

const PLUGIN = 'plugin:';

/** Plugin UIs hear their plugin's topics (and reconnects) through erxes-ui's runtime. */
export const pluginLive = (
  listener: (message: { plugin: string; topics: string[] } | { resync: true }) => void,
) =>
  live.subscribe((message) => {
    if (message.event === 'typing') return;

    if (message.event === 'resync') {
      listener({ resync: true });

      return;
    }

    const byPlugin = new Map<string, string[]>();

    for (const topic of message.data.topics) {
      if (!topic.startsWith(PLUGIN)) continue;

      const rest = topic.slice(PLUGIN.length);
      const at = rest.indexOf(':');
      const plugin = rest.slice(0, at);

      byPlugin.set(plugin, [...(byPlugin.get(plugin) ?? []), rest.slice(at + 1)]);
    }

    for (const [plugin, topics] of byPlugin) listener({ plugin, topics });
  });

/** Someone typing in a chat conversation the member is in (`typing` on the live stream). */
export const onTyping = (listener: (typing: StreamTyping) => void) =>
  live.subscribe((message) => {
    if (message.event === 'typing') listener(message.data);
  });
