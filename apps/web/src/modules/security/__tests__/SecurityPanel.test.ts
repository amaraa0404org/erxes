// @vitest-environment happy-dom
import type { AccountSecurity } from '@erxes/core-contract';
import { QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { queryClient } from '~/lib/queryClient';
import type { Owner } from '../confirmFirst';
import { SecurityPanel } from '../SecurityPanel';

const SECURITY: AccountSecurity = {
  email: 'nara@example.test',
  password: { set: true, changedAt: null },
  twoFactor: { on: false, recoveryCodes: null },
  passkeys: [],
  methods: [],
  confirm: { done: false, ways: ['password'] },
};

const NOW = '2026-12-26T00:00:00.000Z';

const device = (id: string, current: boolean) => ({
  id,
  current,
  ipAddress: null,
  userAgent: current ? 'Firefox/140 Linux' : 'Chrome/143 Android Mobile',
  method: null,
  apps: ['erxes', 'erxes-dev'],
  createdAt: NOW,
  updatedAt: NOW,
});

const refused = (code: string, status: number) =>
  Response.json({ defined: true, code, status, message: code }, { status });

/** A server that knows whether this browser confirmed, and what was asked of it. */
const useServer = (passkeys: string | null = null) => {
  const server = { security: SECURITY, confirmed: false, calls: Array.of<string>() };

  const changed = () =>
    server.confirmed ? Response.json({ ok: true }) : refused('CONFIRM_FIRST', 403);

  const answers: Record<string, (body: string) => Response> = {
    '/setup': () =>
      Response.json({
        required: false,
        multiOrg: true,
        registration: true,
        signInPage: null,
        signIn: { password: true, emailCode: true, methods: [], byEmail: false, passkeys },
      }),
    '/security': () => Response.json(server.security),
    '/confirm': (body) => {
      if (!body.includes('Right-pass-1')) return refused('WRONG_PASSWORD', 400);

      server.confirmed = true;

      return Response.json({ ok: true });
    },
    '/password': changed,
    '/sign-out-others': changed,
    '/sessions': () => Response.json([device('here', true), device('phone', false)]),
    '/authorized-apps': () => Response.json([]),
    '/activity': () => Response.json([]),
  };

  vi.stubGlobal('fetch', async (input: Request) => {
    const path = new URL(input.url).pathname.replace(/^\/core\/v1(\/(personal|auth))?/, '');

    if (input.method === 'POST') server.calls.push(path);

    return answers[path]?.(await input.text()) ?? refused('NOT_FOUND', 404);
  });

  return server;
};

let root: Root | undefined;

beforeEach(async () => {
  await i18nReady;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  act(() => root?.unmount());
  queryClient.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const show = async (owner: Owner) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            MemoryRouter,
            null,
            createElement(NuqsAdapter, null, createElement(SecurityPanel, { owner })),
          ),
        ),
      ),
    ),
  );
  await vi.waitFor(() => expect(button('Change password')).toBeDefined());
};

/** The last one of that name: a dialog's comes after the page's. */
const button = (name: string) =>
  [...document.querySelectorAll('button')].findLast(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  );

const press = async (name: string) => {
  await vi.waitFor(() => expect(button(name)).toBeDefined());
  await act(async () => button(name)?.click());
};

const type = async (value: string) => {
  await vi.waitFor(() => expect(document.querySelector('input:not([hidden])')).not.toBeNull());

  const field = document.querySelector<HTMLInputElement>('input:not([hidden])');

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const text = () => document.body.textContent;

describe('Password & security', () => {
  it('has no field on the page, and shows only what the person has', async () => {
    useServer();
    await show('personal');
    await vi.waitFor(() => expect(text()).toContain('This device'));
    expect(document.querySelector('input')).toBeNull();
    expect(text()).toContain('erxes-dev');
    expect(text()).not.toContain('Apps');
    expect(text()).not.toContain('Activity');
    expect(text()).not.toContain('Recovery codes');
  });

  it('asks who it is before the change, says when that is wrong, and once is enough', async () => {
    const server = useServer();

    await show('personal');
    await press('Change password');
    await vi.waitFor(() => expect(text()).toContain("Confirm it's you"));
    await type('Wrong-pass-1');
    await press('Confirm');
    await vi.waitFor(() => expect(text()).toContain("That password isn't right"));
    await type('Right-pass-1');
    await press('Confirm');
    await vi.waitFor(() => expect(text()).toContain('New password'));
    expect(server.calls).toEqual(['/confirm', '/confirm']);

    await type('Another-pass-2');
    await press('Save');
    await vi.waitFor(() => expect(server.calls).toEqual(['/confirm', '/confirm', '/password']));
  });

  it('asks again when the server says the confirmation ran out, then does what was asked', async () => {
    const server = useServer();

    server.security = { ...SECURITY, confirm: { done: true, ways: ['password'] } };
    await show('personal');
    await press('Sign out all others');
    await vi.waitFor(() => expect(text()).toContain("Confirm it's you"));
    await type('Right-pass-1');
    await press('Confirm');
    await vi.waitFor(() =>
      expect(server.calls).toEqual(['/sign-out-others', '/confirm', '/sign-out-others']),
    );
  });

  it('changes nothing when they close the dialog', async () => {
    const server = useServer();

    await show('personal');
    await press('Sign out all others');
    await press('Close');
    await vi.waitFor(() => expect(button('Sign out all others')?.disabled).toBe(false));
    expect(server.calls).toEqual([]);
  });

  it('gives the keyboard back to the button once the dialogs are closed', async () => {
    useServer();
    await show('personal');
    await act(async () => button('Change password')?.focus());
    await press('Change password');
    await type('Right-pass-1');
    await press('Confirm');
    await vi.waitFor(() => expect(text()).toContain('New password'));
    await press('Close');
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Change password')));
  });

  it.each([
    ['keeps passkeys', { passkeyPlatformAuthenticator: true, hybridTransport: false }, 'passkey'],
    ['asks a phone', { passkeyPlatformAuthenticator: false, hybridTransport: true }, 'passkey'],
    [
      'does neither',
      { passkeyPlatformAuthenticator: false, hybridTransport: false },
      'security key',
    ],
    ['leaves it open', {}, 'passkey'],
    ['is not asked', null, 'passkey'],
  ])('names what a browser that %s will ask for', async (_browser, can, asked) => {
    const answers = can ? { getClientCapabilities: () => Promise.resolve(can) } : {};
    const server = useServer(window.location.hostname);

    vi.stubGlobal(
      'PublicKeyCredential',
      Object.assign(() => null, answers),
    );
    server.security = {
      ...SECURITY,
      passkeys: [{ id: 'one', name: 'Phone', createdAt: NOW, lastUsedAt: null }],
      confirm: { done: false, ways: ['passkey', 'password'] },
    };
    await show('personal');
    expect(button('Phone')).toBeDefined();
    await press(`Add a ${asked}`);
    await press('Use my password');
    await press(`Use a ${asked}`);
    await vi.waitFor(() => expect(button('Use my password')).toBeDefined());
    expect(button(`Use a ${asked}`)).toBeDefined();
  });

  it('gives a member of a server with one workspace their own parts', async () => {
    useServer();
    await show('auth');
    expect(text()).toContain('Two-factor sign-in');
    expect(text()).toContain('Other devices');
    expect(text()).not.toContain('This device');
  });
});
