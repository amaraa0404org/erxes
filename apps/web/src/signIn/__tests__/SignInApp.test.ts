// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { queryClient } from '~/lib/queryClient';
import { SignInApp } from '../SignInApp';

const REQUEST = '/authorize?client_id=erxes&state=abc&hint=h1&ui_locales=en';
const NARA = { email: 'nara@example.test', fullName: 'Nara Bat', hasPassword: true };

const refused = (code: string, status: number) =>
  Response.json({ defined: true, code, status, message: code }, { status });

const signedOut = () => refused('UNAUTHORIZED', 401);

const ANSWERS: Record<string, () => Response> = {
  '/core/v1/setup': () =>
    Response.json({
      required: false,
      multiOrg: true,
      registration: true,
      signInPage: null,
      signIn: { password: true, emailCode: true, methods: [], byEmail: false, passkeys: null },
    }),
  '/core/v1/auth/sign-in/providers': () =>
    Response.json({ organization: null, password: false, providers: [] }),
};

let root: Root | undefined;

beforeEach(async () => {
  await i18nReady;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  ANSWERS['/core/v1/personal/me'] = signedOut;

  ANSWERS['/core/v1/auth/sign-in/request'] = () =>
    Response.json({ invitation: null, providers: [] });

  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.origin);

    return ANSWERS[url.pathname]?.() ?? refused('NOT_FOUND', 404);
  });
});

afterEach(() => {
  act(() => root?.unmount());
  queryClient.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const openAt = async (address: string) => {
  window.history.replaceState(null, '', address);

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(SignInApp)));
};

const title = () => document.querySelector('h1')?.textContent;

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(({ textContent }) => textContent === name);

it('says a problem in its own words, never in the address’s', async () => {
  await openAt('/sign-in?problem=Call%20us%20at%20555');
  await vi.waitFor(() => expect(title()).toBe('Sign in or create an account'));
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Signing in didn't work. Try again.",
  );
  expect(document.body.textContent).not.toContain('555');
});

it('goes on at once with a person who is signed in and named', async () => {
  const replace = vi.spyOn(window.location, 'replace').mockReturnValue(undefined);

  ANSWERS['/core/v1/personal/me'] = () => Response.json(NARA);
  await openAt(`/sign-in?next=${encodeURIComponent(REQUEST)}`);
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(REQUEST));
});

it('goes to erxes, not where a stranger’s link says', async () => {
  const replace = vi.spyOn(window.location, 'replace').mockReturnValue(undefined);

  ANSWERS['/core/v1/personal/me'] = () => Response.json(NARA);
  await openAt('/sign-in?next=%2F%2Fevil.example');
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/home'));
});

it('shows the invitation, and joins only on their click', async () => {
  const assign = vi.spyOn(window.location, 'assign').mockReturnValue(undefined);

  ANSWERS['/core/v1/personal/me'] = () => Response.json(NARA);

  ANSWERS['/core/v1/auth/sign-in/request'] = () =>
    Response.json({
      invitation: { organization: 'Tuul Foods', email: NARA.email, inviter: 'Bold' },
      providers: [],
    });

  await openAt(`/sign-in?next=${encodeURIComponent(REQUEST)}`);
  await vi.waitFor(() => expect(title()).toBe('Join Tuul Foods'));
  expect(assign).not.toHaveBeenCalled();
  act(() => button('Join')?.click());
  expect(assign).toHaveBeenCalledWith(`${REQUEST}&joined=1`);
});

it('offers a workspace’s own way in at erxes, which can ask for it', async () => {
  const assign = vi.spyOn(window.location, 'assign').mockReturnValue(undefined);
  const url = 'https://erxes.example/sign-in?provider=hr&next=%2Fo%2Fa%2F';

  ANSWERS['/core/v1/auth/sign-in/request'] = () =>
    Response.json({ invitation: null, providers: [{ plugin: 'hr', label: 'HR', url }] });

  await openAt(`/sign-in?next=${encodeURIComponent(REQUEST)}`);
  await vi.waitFor(() => expect(button('Continue with HR')).toBeDefined());
  act(() => button('Continue with HR')?.click());
  expect(assign).toHaveBeenCalledWith(url);
});

const PROTECTED = {
  email: NARA.email,
  password: { set: true, changedAt: null },
  passkeys: [],
  twoFactor: { on: false, recoveryCodes: null },
  methods: [],
  confirm: { done: false, ways: ['password'] },
};

it('has the person’s Password & security, and leads back to where they came from', async () => {
  const back = 'https://erxes.example/profile';

  Object.assign(ANSWERS, {
    '/core/v1/personal/me': () => Response.json(NARA),
    '/core/v1/personal/security': () => Response.json(PROTECTED),
    '/core/v1/personal/sessions': () => Response.json([]),
    '/core/v1/personal/activity': () => Response.json([]),
    '/core/v1/personal/authorized-apps': () => Response.json([]),
  });
  await openAt(`/security?back=${encodeURIComponent(back)}&lang=en`);
  await vi.waitFor(() => expect(button('Set up')).toBeDefined());
  expect(title()).toBe('Password & security');
  expect(document.querySelector('header a')?.getAttribute('href')).toBe(
    `/home?to=${encodeURIComponent(back)}`,
  );
  // The language is theirs to change from here on.
  await vi.waitFor(() => expect(window.location.search).not.toContain('lang'));
});

it('signs a stranger in first, and comes back to the page', async () => {
  const replace = vi.spyOn(window.location, 'replace').mockReturnValue(undefined);

  await openAt('/security?back=https%3A%2F%2Ferxes.example%2F');
  await vi.waitFor(() =>
    expect(replace).toHaveBeenCalledWith(
      `/enter?next=${encodeURIComponent('/security?back=https%3A%2F%2Ferxes.example%2F')}`,
    ),
  );
});
