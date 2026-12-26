// @vitest-environment happy-dom
import { IconCalculator } from '@tabler/icons-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { paths } from '~/lib/paths';
import { useLeaveWarning } from '~/lib/useLeaveWarning';
import { CORE_APPS, type NavApp } from '../apps';
import { WorkspaceBack } from '../CoreTabBack';
import { DetourLink } from '../returnTrip';

vi.mock('~/modules/auth/session', () => ({ useCan: () => () => true }));

const LEDGER: NavApp = {
  id: 'plugin:ledger_ui',
  label: 'Ledger',
  icon: IconCalculator,
  path: 'ledger',
  kind: 'plugin',
};

const APPS = [...CORE_APPS, LEDGER];

let root: Root | undefined;

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

const Address = () => {
  const { pathname, search } = useLocation();

  return createElement('output', null, pathname + search);
};

const Unsaved = () => {
  useLeaveWarning(true);

  return null;
};

/** An app's first page, which sends on to its first list a while after it opened. */
const SendsOnLater = ({ list }: { list: string }) => {
  const navigate = useNavigate();

  useEffect(() => {
    const sendOn = () => void navigate(list, { replace: true });

    window.addEventListener('send-on', sendOn);

    return () => window.removeEventListener('send-on', sendOn);
  }, [navigate, list]);

  return null;
};

/** Opens `address` as a link in a new tab does: nothing before it. */
const open = async (address: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ data: [] }))),
  );
  window.history.replaceState(null, '', address);

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(
          BrowserRouter,
          null,
          createElement(WorkspaceBack, { apps: APPS }),
          createElement(Address),
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: '/contacts',
              element: createElement(Navigate, { to: paths.contacts.customers, replace: true }),
            }),
            createElement(Route, {
              path: '/ledger',
              element: createElement(SendsOnLater, { list: '/ledger/accounts' }),
            }),
            createElement(Route, {
              path: '/ledger/draft',
              element: createElement(Unsaved),
            }),
            createElement(Route, {
              path: '/reports',
              element: createElement(
                DetourLink,
                { to: paths.settings.roleNew, back: 'Sales report' },
                'New role',
              ),
            }),
            createElement(Route, { path: '*', element: null }),
          ),
        ),
      ),
    );
  });
};

const address = () => document.querySelector('output')?.textContent;

const back = () => {
  const button = document.querySelector<HTMLElement>('[aria-label^="Back"]');

  if (!button) throw new Error('No back button');

  return button;
};

const click = (element: HTMLElement | null | undefined) =>
  act(async () => {
    element?.click();
  });

describe('back from a page opened by a link', () => {
  it.each([
    ['a customer', '/contacts/customers/c1', '/contacts/customers'],
    ['an object’s record', '/objects/car/r1', '/objects/car'],
    ['a settings page', '/settings/team-members', '/settings'],
    ['a role', '/settings/roles/sales', '/settings/roles'],
    ['a plugin’s inner page', '/ledger/accounts/a1', '/ledger'],
    ['a plugin’s first page', '/ledger', '/'],
    ['the assistant', '/assistant', '/'],
    ['a page that doesn’t exist', '/nowhere/at/all', '/'],
  ])('goes a level up from %s', async (_name, from, to) => {
    await open(from);
    await click(back());

    expect(address()).toBe(to);
  });

  it('goes past a page that leads straight back', async () => {
    await open('/contacts/customers');
    await click(back());

    expect(address()).toBe('/');
  });

  it('goes past it too when the next click comes before it sends on', async () => {
    await open('/ledger/accounts');
    await click(back());
    expect(address()).toBe('/ledger');

    await act(async () => {
      back().click();
      window.dispatchEvent(new Event('send-on'));
    });

    expect(address()).toBe('/');
  });

  it('stays, dimmed, on the first page of all', async () => {
    await open('/');

    expect(back().getAttribute('aria-disabled')).toBe('true');
    await click(back());
    expect(address()).toBe('/');
  });

  it('asks before leaving unsaved changes', async () => {
    await open('/ledger/draft');
    await click(back());
    expect(address()).toBe('/ledger/draft');

    const leave = [...document.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Leave',
    );

    await click(leave);
    expect(address()).toBe('/ledger');
  });
});

/** As plugins ask about unsaved work: they stop a link's click before the page hears it. */
const holdLinks = () => {
  const held: (string | null)[] = [];

  const hold = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;

    if (!link) return;

    event.preventDefault();
    event.stopPropagation();
    held.push(link.getAttribute('href'));
  };

  document.addEventListener('click', hold, true);

  return { held, release: () => document.removeEventListener('click', hold, true) };
};

describe('back from a plugin’s form with unsaved work', () => {
  it('waits for the plugin, which is told where it goes', async () => {
    await open('/ledger/accounts/a1');
    const { held, release } = holdLinks();

    await click(back().querySelector('svg')?.parentElement);
    release();

    expect(held).toEqual(['/ledger']);
    expect(address()).toBe('/ledger/accounts/a1');
  });
});

describe('back on a detour', () => {
  it('names where it started and goes straight there', async () => {
    await open('/reports');
    expect(back().getAttribute('aria-label')).toBe('Back');

    await click(document.querySelector<HTMLElement>('a[href="/settings/roles/new"]'));
    expect(address()).toBe('/settings/roles/new');
    expect(back().getAttribute('aria-label')).toBe('Back to Sales report');

    await click(back());
    expect(address()).toBe('/reports');
    expect(back().getAttribute('aria-label')).toBe('Back');
  });
});
