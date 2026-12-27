// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { queryClient as Client } from '~/lib/queryClient';

const PAGE = '/o/gobi/contacts?status=new';
const START = '/core/v1/sign-in/start';

const refused = (code: string, status: number) =>
  Response.json({ defined: true, code, status, message: code }, { status });

const signIn = { password: true, emailCode: true, methods: [], byEmail: false, passkeys: null };

const list = (orgIds: string[], personal: boolean) => ({
  personal,
  scoped: true,
  homeOrgId: orgIds[0] ?? null,
  organizations: orgIds.map((orgId) => ({
    orgId,
    name: orgId,
    logoUrl: null,
    role: 'Member',
    userId: `u-${orgId}`,
    owner: false,
    signIn: null,
  })),
});

/** A live stream that never says anything. */
class SilentStream extends EventTarget {
  readyState = 1;
  close = () => {
    this.readyState = 2;
  };
}

/** What core answers a call by its path; each test says what differs. */
const ANSWERS: Record<string, () => Response> = {
  '/core/v1/auth/me': () => refused('UNAUTHORIZED', 401),
  '/core/v1/setup': () =>
    Response.json({
      required: false,
      multiOrg: true,
      registration: false,
      signInPage: START,
      signIn,
    }),
  '/core/v1/auth/sign-in/providers': () =>
    Response.json({ organization: 'Gobi', password: true, providers: [] }),
  '/core/v1/auth/sign-in': () => refused('INVALID_CREDENTIALS', 401),
  '/core/v1/auth/password-reset': () => Response.json({ ok: true }),
  '/core/v1/personal/start': () => Response.json({ ok: true }),
};

let root: Root | undefined;
let App: () => ReturnType<typeof createElement>;
let queryClient: typeof Client;
let core = ANSWERS;
let sent: { path: string; body: unknown }[] = [];

const bodyOf = async (request: Request): Promise<unknown> => {
  const text = await request.text();

  return text ? JSON.parse(text) : null;
};

// The app reads its workspace from the address as it loads.
beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, '', PAGE);
  ({ App } = await import('~/App'));
  ({ queryClient } = await import('~/lib/queryClient'));
  await (
    await import('~/i18n')
  ).i18nReady;
});

beforeEach(() => {
  core = ANSWERS;
  sent = [];
  window.history.replaceState(null, '', PAGE);
  vi.stubGlobal('EventSource', SilentStream);
  vi.stubGlobal('BroadcastChannel', undefined);

  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(
      input instanceof Request ? input : new URL(input, window.location.origin),
      init,
    );

    const path = new URL(request.url).pathname;

    if (request.method !== 'GET') sent.push({ path, body: await bodyOf(request) });

    return core[path]?.() ?? refused('NOT_FOUND', 404);
  });
});

afterEach(() => {
  act(() => root?.unmount());
  queryClient.clear();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Waits, as React draws, until the page shows what `check` wants. */
const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      check();
    },
    { timeout: 10_000 },
  );

const open = async (title: string) => {
  const container = document.body.appendChild(document.createElement('div'));

  root = createRoot(container);
  await act(async () => root?.render(createElement(App)));
  await until(() => expect(document.querySelector('h1')?.textContent).toBe(title));
};

const type = (selector: string, value: string) =>
  act(async () => {
    const field = document.querySelector<HTMLInputElement>(selector);

    if (!field) throw new Error(`No field ${selector}`);

    // As typing does: React hears of a value it didn't set itself.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

const press = (name: string) =>
  act(async () => {
    const button = [...document.querySelectorAll('button')].find(
      (one) => one.textContent?.trim() === name,
    );

    if (!button) throw new Error(`No button "${name}"`);

    button.click();
  });

describe(
  'a page of a workspace whose members have passwords of their own, signed out',
  { timeout: 60_000 },
  () => {
    it('asks for the email and password there, in the workspace the page is of', async () => {
      await open('Gobi');
      expect(window.location.pathname + window.location.search).toBe(PAGE);

      await type('input[type="email"]', 'saraa@gobi.example');
      await type('input[type="password"]', 'Gobi-pass-1');
      await press('Sign in');

      await until(() =>
        expect(sent).toContainEqual({
          path: '/core/v1/auth/sign-in',
          body: { email: 'saraa@gobi.example', password: 'Gobi-pass-1', organizationId: 'gobi' },
        }),
      );
    });

    it('sends whoever forgot the password a link for that workspace', async () => {
      await open('Gobi');
      await type('input[type="email"]', 'saraa@gobi.example');
      await press('Forgot password?');

      await until(() =>
        expect(sent).toContainEqual({
          path: '/core/v1/auth/password-reset',
          body: { email: 'saraa@gobi.example', organizationId: 'gobi' },
        }),
      );
    });

    it('leads to the person’s erxes account, and back to the page', async () => {
      const assign = vi.spyOn(window.location, 'assign').mockReturnValue(undefined);

      await open('Gobi');
      await press('Continue with my erxes account');
      expect(assign).toHaveBeenCalledWith(
        `${START}?${new URLSearchParams({ next: PAGE, lang: 'en' }).toString()}`,
      );
    });

    it('is offered to somebody signed in to another workspace alone', async () => {
      core = {
        ...ANSWERS,
        '/core/v1/auth/me': () => refused('WORKSPACE_UNAVAILABLE', 403),
        '/core/v1/workspaces': () => Response.json(list(['lake'], false)),
      };

      await open('You can’t open this workspace');
      await until(() => expect(document.body.textContent).toContain('Sign in to this workspace'));
      await press('Sign in to this workspace');
      await until(() => expect(document.querySelector('h1')?.textContent).toBe('Gobi'));
    });
  },
);

it('a workspace where people come in as themselves sends them to the one sign-in page', async () => {
  const replace = vi.spyOn(window.location, 'replace').mockReturnValue(undefined);

  core = {
    ...ANSWERS,
    '/core/v1/auth/sign-in/providers': () =>
      Response.json({ organization: null, password: false, providers: [] }),
  };

  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root?.render(createElement(App)));
  await until(() =>
    expect(replace).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent(PAGE)}`),
  );
});
