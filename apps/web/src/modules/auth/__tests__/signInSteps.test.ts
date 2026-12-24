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
  signIn: { password: true, emailCode: true, methods: [], byEmail: true },
};

const refused = (code: string, status: number) =>
  Response.json({ defined: true, code, status, message: code }, { status });

const ANSWERS: Record<string, () => Response> = {
  '/core/v1/auth/me': () => refused('UNAUTHORIZED', 401),
  '/core/v1/setup': () => Response.json(SETUP),
  '/core/v1/auth/sign-in/providers': () => Response.json({ providers: [] }),
  '/core/v1/auth/sign-in/at': () => Response.json({ redirect: '/core/v1/sign-in/sso?email=x' }),
  '/core/v1/personal/ticket': () =>
    Response.json({
      ticket: 'a-ticket-of-erin',
      email: 'erin@example.test',
      fullName: 'Erin Test',
      invitations: [],
    }),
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

const nameField = () =>
  [...document.querySelectorAll('input')].find((input) => input.value === 'Erin Test');

it('keeps a new person on the step they reached when the sign-in is checked again', async () => {
  // How another service's sign-in brings back someone without an account.
  window.history.replaceState(null, '', '/#ticket=a-ticket-of-erin');

  await openApp();
  await vi.waitFor(() => expect(nameField()).toBeDefined());

  const field = nameField();

  await act(() => recheckSession());

  expect(nameField()).toBe(field);
});

it('asks for no password where the email signs in at its company', async () => {
  window.history.replaceState(null, '', '/');
  await openApp();
  await vi.waitFor(() => expect(inputOf('password')).not.toBeNull());

  await typeEmail('erin@company.test');
  await vi.waitFor(() => expect(inputOf('password')).toBeNull());
  expect(document.body.textContent).toContain('You sign in at your company');

  // Another email is somebody else, until they leave the field.
  await typeEmail('erin');
  await vi.waitFor(() => expect(inputOf('password')).not.toBeNull());
});
