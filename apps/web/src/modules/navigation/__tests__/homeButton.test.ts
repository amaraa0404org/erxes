// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { useLeaveWarning } from '~/lib/useLeaveWarning';
import { PERSON } from '~/modules/personal/__tests__/person';
import { ProfileHome, WorkspaceHome } from '../HomeButton';

let root: Root | undefined;

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
});

const Address = () => createElement('output', null, useLocation().pathname);

const Unsaved = () => {
  useLeaveWarning(true);

  return null;
};

const open = async (at: string, button: ReactNode) => {
  window.history.replaceState(null, '', at);

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        BrowserRouter,
        null,
        button,
        createElement(Address),
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/ledger/draft', element: createElement(Unsaved) }),
          createElement(Route, { path: '*', element: null }),
        ),
      ),
    );
  });
};

const inWorkspace = (at: string, picking = false) =>
  open(at, createElement(WorkspaceHome, { picking }));

const address = () => document.querySelector('output')?.textContent;

const home = () => document.querySelector<HTMLElement>('a[aria-label="Home"]');

const click = (element: HTMLElement | null | undefined, how: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...how });

  return act(async () => {
    element?.dispatchEvent(event);

    return event;
  });
};

describe('the Home button in a workspace', () => {
  it('opens Home and is then the current page', async () => {
    await inWorkspace('/ledger/accounts');
    expect(home()?.getAttribute('aria-current')).toBeNull();
    await click(home());

    expect(address()).toBe('/');
    expect(home()?.getAttribute('aria-current')).toBe('page');
  });

  it('adds one step to go back over, however often it is pressed', async () => {
    await inWorkspace('/ledger/accounts');

    const before = window.history.length;

    await click(home());
    await click(home());

    expect(window.history.length).toBe(before + 1);
  });

  it('leaves a click for a new tab to the browser', async () => {
    await inWorkspace('/ledger/accounts');

    const { defaultPrevented } = await click(home(), { ctrlKey: true });

    expect(defaultPrevented).toBe(false);
    expect(address()).toBe('/ledger/accounts');
  });

  it('asks before leaving unsaved changes', async () => {
    await inWorkspace('/ledger/draft');
    await click(home());
    expect(address()).toBe('/ledger/draft');

    await click(
      [...document.querySelectorAll('button')].find(({ textContent }) => textContent === 'Leave'),
    );
    expect(address()).toBe('/');
  });

  it('gives the current mark to the picker’s tab while parts of Home are picked', async () => {
    await inWorkspace('/', true);

    expect(home()?.getAttribute('aria-current')).toBeNull();
  });
});

const ORGANIZATION = {
  name: 'Acme',
  role: 'Owner',
  owner: true,
  userId: 'u1',
  logoUrl: null,
  signIn: null,
};

const onProfile = (orgIds: string[]) => {
  const organizations = orgIds.map((orgId) => ({ ...ORGANIZATION, orgId }));

  return open('/profile', createElement(ProfileHome, { person: { ...PERSON, organizations } }));
};

describe('the Home button on Profile', () => {
  it('leads to the home of the workspace used last', async () => {
    window.localStorage.setItem('erxes:ui:last-workspace', JSON.stringify('northwind'));
    await onProfile(['acme', 'northwind']);

    expect(home()?.getAttribute('href')).toMatch(/^\/o\/northwind\/(#|$)/);
  });

  it('is not there without a workspace', async () => {
    await onProfile([]);

    expect(home()).toBeNull();
  });
});
