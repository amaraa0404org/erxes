// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  liveOptions,
  personLiveOptions,
  pluginLive,
  useLiveUpdates,
  usePersonUpdates,
} from '../live';
import { FakeSocket } from './fakeSocket';

const stream = () => FakeSocket.current();

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

let root: Root | null = null;

const fetches = { a: 0, b: 0 };

const Page = () => {
  useLiveUpdates();
  useQuery({
    queryKey: ['runs', 'a'],
    queryFn: () => ++fetches.a,
    ...liveOptions(['automations.runs:a']),
  });
  useQuery({
    queryKey: ['runs', 'b'],
    queryFn: () => ++fetches.b,
    ...liveOptions(['automations.runs:b']),
  });

  return null;
};

describe('queries kept fresh by the live stream', () => {
  beforeAll(() => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  });

  beforeEach(async () => {
    fetches.a = 0;
    fetches.b = 0;
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('BroadcastChannel', undefined);

    const container = document.createElement('div');

    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root?.render(
        createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Page)),
      ),
    );
    await settle();
    stream().hello();
    await settle();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    vi.unstubAllGlobals();
  });

  it('refetches only the queries that show a changed topic', async () => {
    const before = { ...fetches };

    stream().tell({ event: 'changed', data: { topics: ['automations.runs:a'] } });
    await settle();

    expect(fetches).toEqual({ a: before.a + 1, b: before.b });
  });

  it('refetches every live query after a resync', async () => {
    const before = { ...fetches };

    stream().tell({ event: 'resync' });
    await settle();

    expect(fetches).toEqual({ a: before.a + 1, b: before.b + 1 });
  });

  it('keeps the person’s own queries by their own stream, apart from the workspace’s', async () => {
    const ofWorkspace = stream();
    let reads = 0;

    const Person = () => {
      usePersonUpdates();
      useQuery({
        queryKey: ['invitations'],
        queryFn: () => ++reads,
        ...personLiveOptions(['invitations']),
      });

      return null;
    };

    const container = document.createElement('div');
    const own = createRoot(container);

    act(() =>
      own.render(
        createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Person)),
      ),
    );
    await settle();
    expect(stream()).not.toBe(ofWorkspace);
    stream().hello();
    await settle();

    const before = { ...fetches, reads };

    ofWorkspace.tell({ event: 'changed', data: { topics: ['invitations'] } });
    stream().tell({ event: 'changed', data: { topics: ['automations.runs:a'] } });
    await settle();
    expect({ ...fetches, reads }).toEqual(before);

    stream().tell({ event: 'changed', data: { topics: ['invitations'] } });
    await settle();
    expect(reads).toBe(before.reads + 1);
    act(() => own.unmount());
  });

  it('hands a plugin its own topics, grouped by plugin, and nothing of core’s', async () => {
    const heard: unknown[] = [];
    const stop = pluginLive((message) => heard.push(message));

    stream().tell({
      event: 'changed',
      data: {
        topics: [
          'inbox',
          'timeline:customer:c1',
          'plugin:hr:leave.requests',
          'plugin:hr:leave:1',
          'plugin:sales:deals',
        ],
      },
    });
    await settle();
    stop();

    expect(heard).toEqual([
      { plugin: 'hr', topics: ['leave.requests', 'leave:1'] },
      { plugin: 'sales', topics: ['deals'] },
    ]);
  });
});
