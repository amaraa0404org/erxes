// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import type { Plugin } from '@erxes/core-contract';
import { createRoot, type Root } from 'react-dom/client';
import { hostedPlugin } from '../hostedPlugin';
import { HostedFrame } from '../HostedFrame';
import { HELLO } from '../hostedFrameMessages';

const FRAME = {
  url: 'https://runtime.test/ui/visits/abc/',
  pages: [
    { path: 'all', title: 'Visits', icon: 'map-pin' },
    { path: 'plan', title: 'Plan', icon: 'calendar' },
  ],
};

const plugin = (
  more: Partial<Plugin> = {},
  manifest: Partial<Plugin['manifest']> = {},
): Plugin => ({
  name: 'visits',
  publisher: 'dev',
  requestedScopes: [],
  requestedSites: [],
  needsApproval: false,
  stopped: false,
  byLink: false,
  installation: {
    status: 'active',
    statusReason: null,
    grantedScopes: [],
    grantedSites: [],
    installedAt: '2026-12-26T00:00:00.000Z',
  },
  manifest: { title: 'Visits', version: '1', frame: FRAME, ...manifest },
  ...more,
});

let root: Root | undefined;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

/** The frame as erxes draws it, and the end of the port the plugin would get. */
const openFrame = async (getSession = async () => ({ token: 't', expiresAt: 'soon' })) => {
  const container = document.createElement('div');
  const did: unknown[] = [];
  const told: unknown[] = [];

  document.body.append(container);
  root = createRoot(container);

  const draw = (page: string, branchIds?: string[]) =>
    act(async () =>
      root?.render(
        createElement(HostedFrame, {
          title: 'Visits',
          src: 'about:blank',
          context: {
            page,
            theme: 'light',
            language: 'en',
            timezone: 'Asia/Ulaanbaatar',
            ...(branchIds && { branchIds }),
          },
          pages: ['all', 'plan'],
          getSession,
          onNavigate: (to, atOnce) => did.push(`${atOnce ? 'on' : 'goes'} to ${to}`),
          onFollow: (branch) => did.push(`follows ${branch}`),
          onToast: ({ tone, text }) => did.push(`${tone} ${text}`),
          onLeft: () => did.push('left'),
        }),
      ),
    );

  await draw('all');

  const frame = container.querySelector('iframe');

  if (!frame) throw new Error('no frame');

  let port: MessagePort | undefined;

  Object.defineProperty(frame, 'contentWindow', {
    value: {
      postMessage: (hello: unknown, _to: string, [given]: MessagePort[]) => {
        told.push(hello);
        port = given;
        given?.addEventListener('message', ({ data }) => told.push(data));
        given?.start();
      },
    },
  });

  const load = () => act(async () => void frame.dispatchEvent(new Event('load')));

  return {
    container,
    frame,
    did,
    told,
    draw,
    load,
    say: (data: unknown) => port?.postMessage(data),
  };
};

describe('a plugin whose screens run in a closed frame', () => {
  it('joins the apps by its manifest alone, under its own name', () => {
    expect(hostedPlugin(plugin())).toMatchObject([
      {
        remote: 'frame:visits',
        plugin: 'visits',
        title: 'Visits',
        config: { name: 'visits', path: 'visits', recordSections: [], settings: [] },
        frame: FRAME,
      },
    ]);
  });

  it('keeps its place while it is stopped: its own frame says so', () => {
    expect(hostedPlugin(plugin({ stopped: true }))).toHaveLength(1);
  });

  it('is no app where it isn’t installed, has no screens or is the server’s own', () => {
    expect(hostedPlugin(plugin({ installation: null }))).toEqual([]);
    expect(hostedPlugin(plugin({}, { frame: undefined }))).toEqual([]);
    expect(hostedPlugin(plugin({ publisher: null }))).toEqual([]);
  });

  it('is sandboxed without an origin, and hears erxes only through its port', async () => {
    const { frame, told, draw, load } = await openFrame();

    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');

    await load();
    await vi.waitFor(() =>
      expect(told).toEqual([
        HELLO,
        {
          type: 'context',
          context: { page: 'all', theme: 'light', language: 'en', timezone: 'Asia/Ulaanbaatar' },
        },
      ]),
    );
    await draw('plan');
    await vi.waitFor(() =>
      expect(told.at(-1)).toEqual({
        type: 'context',
        context: { page: 'plan', theme: 'light', language: 'en', timezone: 'Asia/Ulaanbaatar' },
      }),
    );
  });

  it('may go to its own pages, say short things and ask for its token, and nothing else', async () => {
    const { did, told, load, say } = await openFrame();

    await load();

    for (const odd of [
      null,
      7,
      'navigate',
      { type: 'signOut' },
      { type: 'navigate', page: '../settings' },
      { type: 'navigate', page: 'https://evil.test' },
      { type: 'toast', text: { toString: 1 } },
      { type: 'session', id: 'x' },
    ]) {
      say(odd);
    }

    say({ type: 'navigate', page: 'plan' });
    say({ type: 'toast', tone: 'odd', text: 'x'.repeat(5000) });
    say({ type: 'toast', text: 'saved' });
    say({ type: 'session', id: 3 });

    await vi.waitFor(() =>
      expect(told.at(-1)).toEqual({
        type: 'session',
        id: 3,
        session: { token: 't', expiresAt: 'soon' },
      }),
    );
    expect(did).toEqual(['on to plan', `success ${'x'.repeat(200)}`, 'success saved']);
  });

  it('tells a page that only sends on to another from one someone left', async () => {
    const { did, draw, load, say } = await openFrame();

    await load();
    await new Promise((resolve) => setTimeout(resolve, 600));
    say({ type: 'navigate', page: 'plan' });
    await vi.waitFor(() => expect(did).toEqual(['goes to plan']));

    await draw('plan');
    say({ type: 'navigate', page: 'all' });
    await vi.waitFor(() => expect(did).toEqual(['goes to plan', 'on to all']));
  });

  it('counts from when its page shows, which may be after the frame has loaded', async () => {
    const { did, load, say } = await openFrame();

    await load();
    await new Promise((resolve) => setTimeout(resolve, 600));
    say({ type: 'opened' });
    say({ type: 'navigate', page: 'plan' });
    await vi.waitFor(() => expect(did).toEqual(['on to plan']));
  });

  it('says it keeps to the top bar’s branch, and hears each change of it', async () => {
    const { did, told, draw, load, say } = await openFrame();
    const context = { page: 'all', theme: 'light', language: 'en', timezone: 'Asia/Ulaanbaatar' };

    await load();
    say({ type: 'follows', branch: 'b1' });
    say({ type: 'follows', branch: true });
    say({ type: 'follows', branch: false });
    await vi.waitFor(() => expect(did).toEqual(['follows true', 'follows false']));

    await draw('all', ['b1']);
    await draw('all', ['b1']);
    await draw('all', ['b1', 'b2']);
    await vi.waitFor(() =>
      expect(told.slice(1)).toEqual([
        { type: 'context', context },
        { type: 'context', context: { ...context, branchIds: ['b1'] } },
        { type: 'context', context: { ...context, branchIds: ['b1', 'b2'] } },
      ]),
    );
  });

  it('is told when it gets no token', async () => {
    const { told, load, say } = await openFrame(() => Promise.reject(new Error('uninstalled')));

    await load();
    say({ type: 'session', id: 1 });
    await vi.waitFor(() => expect(told.at(-1)).toEqual({ type: 'session', id: 1, session: null }));
  });

  it('is closed when it opens another page', async () => {
    const { container, did, load } = await openFrame();

    await load();
    await load();
    expect(did).toEqual(['left']);
    expect(container.querySelector('iframe')).toBeNull();
  });
});
