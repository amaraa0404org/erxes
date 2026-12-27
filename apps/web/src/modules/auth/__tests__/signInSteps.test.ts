// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { App } from '~/App';
import { i18nReady } from '~/i18n';
import { queryClient, recheckSession } from '~/lib/queryClient';

const SETUP = {
  required: false,
  multiOrg: true,
  registration: true,
  signInPage: null,
  signIn: { password: true, emailCode: true, methods: [], byEmail: true },
};

const refused = (code: string, status: number) =>
  Response.json({ defined: true, code, status, message: code }, { status });

const ANSWERS: Record<string, () => Response> = {
  '/core/v1/auth/me': () => refused('UNAUTHORIZED', 401),
  '/core/v1/setup': () => Response.json(SETUP),
  '/core/v1/auth/sign-in/providers': () =>
    Response.json({ organization: null, password: false, providers: [] }),
  '/core/v1/auth/sign-in/at': () => Response.json({ redirect: '/core/v1/sign-in/sso?email=x' }),
  '/core/v1/personal/start': () => Response.json({ ok: true }),
};

let root: Root | undefined;

beforeEach(async () => {
  await i18nReady;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.origin);

    // As slow as a network, so the page shows while a question is out.
    return new Promise((resolve) => {
      setTimeout(() => resolve(ANSWERS[url.pathname]?.() ?? refused('NOT_FOUND', 404)), 20);
    });
  });
});

afterEach(() => {
  act(() => root?.unmount());
  queryClient.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const openApp = async () => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(App)));
};

const inputOf = (type: string) => document.querySelector<HTMLInputElement>(`input[type="${type}"]`);

const typeEmail = (email: string) =>
  act(async () => {
    const field = inputOf('email');

    if (!field) throw new Error('no email field');

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, email);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });

const press = (name: string) =>
  act(async () => {
    const button = [...document.querySelectorAll('button')].find(
      ({ textContent }) => textContent === name,
    );

    if (!button) throw new Error(`no ${name} button`);

    button.click();
  });

const firstDigit = () => document.querySelector('input[autocomplete="one-time-code"]');

it('sends every signed-out page to the one sign-in page, which also signs up', async () => {
  window.history.replaceState(null, '', '/settings/profile?tab=photo');
  await openApp();
  await vi.waitFor(() => expect(inputOf('email')).not.toBeNull());

  expect(window.location.pathname).toBe('/sign-in');
  expect(new URLSearchParams(window.location.search).get('next')).toBe(
    '/settings/profile?tab=photo',
  );
  expect(document.querySelector('h1')?.textContent).toBe('Sign in or create an account');
});

it('leaves for the sign-in server where people sign in at one of its own, page and all', async () => {
  const replace = vi.spyOn(window.location, 'replace').mockReturnValue(undefined);

  ANSWERS['/core/v1/setup'] = () =>
    Response.json({ ...SETUP, signInPage: '/core/v1/sign-in/erxes' });
  window.history.replaceState(null, '', '/settings/profile?tab=photo');
  await openApp();
  await vi.waitFor(() =>
    expect(replace).toHaveBeenCalledWith(
      '/core/v1/sign-in/erxes?next=%2Fsettings%2Fprofile%3Ftab%3Dphoto&lang=en',
    ),
  );

  ANSWERS['/core/v1/setup'] = () => Response.json(SETUP);
  replace.mockRestore();
});

it('gets past a forgotten password on the same page', async () => {
  window.history.replaceState(null, '', '/sign-in');
  await openApp();
  await vi.waitFor(() => expect(inputOf('email')).not.toBeNull());
  await press('Use a password');
  await press('Forgot password?');
  expect(document.body.textContent).toContain('Enter your email');

  await typeEmail('erin@example.test');
  await press('Forgot password?');
  await vi.waitFor(() => expect(firstDigit()).not.toBeNull());
  expect(document.querySelector('h1')?.textContent).toBe('Choose a new password');
  expect(window.location.pathname).toBe('/sign-in');

  // Back to a typo in the address: it is still there to mend.
  await press('Change');
  expect(inputOf('email')?.value).toBe('erin@example.test');
});

it('keeps the email typed before the server said which plugins sign people in', async () => {
  const [setup, providers] = ['/core/v1/setup', '/core/v1/auth/sign-in/providers'];
  const before = { setup: ANSWERS[setup], providers: ANSWERS[providers] };

  const answered = vi.fn<() => Response>(() =>
    Response.json({ organization: 'Gobi', password: true, providers: [] }),
  );

  // A server of one workspace, whose members all have passwords there.
  ANSWERS[setup] = () =>
    Response.json({ ...SETUP, multiOrg: false, signIn: { ...SETUP.signIn, emailCode: false } });
  ANSWERS[providers] = answered;

  window.history.replaceState(null, '', '/sign-in');
  await openApp();
  await vi.waitFor(() => expect(inputOf('email')).not.toBeNull());
  await typeEmail('erin@example.test');
  await vi.waitFor(() => expect(answered).toHaveBeenCalled());
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(inputOf('email')?.value).toBe('erin@example.test');

  Object.assign(ANSWERS, { [setup]: before.setup, [providers]: before.providers });
});

it('keeps a person on the code they are typing when the sign-in is checked again', async () => {
  window.history.replaceState(null, '', '/');
  await openApp();
  await vi.waitFor(() => expect(inputOf('email')).not.toBeNull());
  await typeEmail('erin@example.test');
  await press('Continue');
  await vi.waitFor(() => expect(firstDigit()).not.toBeNull());
  expect(document.body.textContent).toContain('erin@example.test');

  const field = firstDigit();

  await act(() => recheckSession());

  expect(firstDigit()).toBe(field);
});

it('asks for no password where the email signs in at its company', async () => {
  window.history.replaceState(null, '', '/');
  await openApp();
  await vi.waitFor(() => expect(inputOf('email')).not.toBeNull());
  // A code comes first; the password is asked for on request.
  expect(inputOf('password')).toBeNull();
  await press('Use a password');
  await vi.waitFor(() => expect(inputOf('password')).not.toBeNull());

  await typeEmail('erin@company.test');
  await vi.waitFor(() => expect(inputOf('password')).toBeNull());
  expect(document.body.textContent).toContain('You sign in at your company');

  // Another email is somebody else, until they leave the field.
  await typeEmail('erin');
  await vi.waitFor(() => expect(inputOf('password')).not.toBeNull());
});
