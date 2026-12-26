// @vitest-environment happy-dom
import type { PersonalIdentity } from '@erxes/core-contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { AccountPage } from '../Account';

const PERSON: PersonalIdentity = {
  email: 'nara@example.test',
  username: 'nara.bold',
  fullName: 'Nara Bold',
  firstName: 'Nara',
  lastName: 'Bold',
  avatarUrl: null,
  phone: null,
  description: null,
  links: {},
  timezone: null,
  language: 'en',
  notifyByEmail: true,
  notifyInBrowser: true,
  assistantBody: 'circle',
  assistantColor: 'blue',
  assistantExpression: 'neutral',
  assistantProvider: null,
  assistantModel: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  notificationGroups: {},
  appearance: {
    layout: 'default',
    navPosition: 'start',
    frameColor: 'indigo',
    animate: true,
    startPage: null,
    landing: 'last',
  },
  hasPassword: true,
  twoFactor: false,
  canCreate: true,
  ownedWorkspaces: 0,
  workspaceLimit: 3,
  billingEnabled: false,
  erxesAi: false,
  serverPages: [],
  organizations: [],
  locked: [],
  methods: [],
};

let root: Root;
let saved: unknown[] = [];

const render = async (person: PersonalIdentity) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(MemoryRouter, null, createElement(AccountPage, { person })),
      ),
    ),
  );
};

const labelled = (text: string) => {
  const label = [...document.querySelectorAll('label')].find((item) => item.textContent === text);

  return document.getElementById(label?.htmlFor ?? '');
};

const saveBar = () => document.querySelector('[data-save-bar]');

/** Lets React render for `ms`, a little at a time: `act` holds its work until each wait ends. */
const wait = async (ms: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  if (ms > 20) await wait(ms - 20);
};

const typeUsername = async (value: string) => {
  await act(async () => {
    const input = labelled('Username');

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(500);
};

const saveButton = () => saveBar()?.querySelector<HTMLButtonElement>('button[type=submit]');

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname.endsWith('/username/check')) {
      return Response.json({ free: url.searchParams.get('username') !== 'taken.one' });
    }

    if (request.method === 'POST') saved.push(await request.json());

    return Response.json({ ok: true });
  });
  await i18nReady;
  await i18n.loadNamespaces('personal');
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  saved = [];
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    ...new Intl.DateTimeFormat('en').resolvedOptions(),
    // An older name, which the list of zones may not have.
    timeZone: 'Asia/Calcutta',
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('shows the browser’s time zone until the person chooses one, with nothing left to save', async () => {
  await render(PERSON);

  expect(labelled('Time zone')?.textContent).toMatch(/^Asia\/Calcutta/);
  expect(saveBar()).toBeNull();
});

it('keeps the time zone someone chose', async () => {
  await render({ ...PERSON, timezone: 'Europe/Berlin' });

  expect(labelled('Time zone')?.textContent).toMatch(/^Europe\/Berlin/);
  expect(saveBar()).toBeNull();
});

it('says at the field when a username is taken or can’t be one, and saves a free one', async () => {
  await render(PERSON);

  await typeUsername('taken.one');
  expect(document.body.textContent).toContain('This username is taken');
  expect(saveButton()?.disabled).toBe(true);

  await typeUsername('no spaces');
  expect(document.body.textContent).toContain('Use 3–30 letters, numbers, dots or underscores');

  await typeUsername('Nara_9');
  expect(saveButton()?.disabled).toBe(false);

  await act(async () => saveButton()?.click());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved).toMatchObject([{ username: 'nara_9', timezone: 'Asia/Calcutta' }]);
});
