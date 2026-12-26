// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import type * as Router from '../WorkspaceRouter';

const TOUR = '/o/tuul/tms/tours/new';

let root: Root | undefined;
let WorkspaceRouter: typeof Router.WorkspaceRouter;

// The app reads its workspace from the address as it loads.
beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, '', TOUR);
  ({ WorkspaceRouter } = await import('../WorkspaceRouter'));
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** A page with a link to `to`, and buttons that go there as a script does. */
const Page = ({ to }: { to: string }) => {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  return createElement(
    'main',
    null,
    createElement('output', null, pathname + search),
    createElement(Link, { to }, 'link'),
    createElement('button', { value: 'push', onClick: () => void navigate(to) }),
    createElement('button', {
      value: 'replace',
      onClick: () => void navigate(to, { replace: true }),
    }),
  );
};

/** Workspace `tuul`'s tour page. */
const open = async (to: string) => {
  window.history.replaceState(null, '', TOUR);

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(WorkspaceRouter, null, createElement(Page, { to })));
  });
};

const click = (selector: string) =>
  act(async () => document.querySelector<HTMLElement>(selector)?.click());

const shown = () => document.querySelector('output')?.textContent;

const WAYS = [
  ['a link', 'a'],
  ['navigate', 'button[value="push"]'],
  ['navigate in place', 'button[value="replace"]'],
] as const;

describe('going to an address in a workspace', () => {
  it.each(WAYS)('puts the workspace in front of an app’s page, by %s', async (_name, way) => {
    await open('/tms/bookings?page=2');
    await click(way);

    expect(window.location.pathname + window.location.search).toBe('/o/tuul/tms/bookings?page=2');
    expect(shown()).toBe('/tms/bookings?page=2');
  });

  it.each(WAYS)('takes one that names the workspace as it is, by %s', async (_name, way) => {
    await open('/o/tuul/tms/bookings?page=2');
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/o/tuul/tms/bookings?page=2');
    await click(way);

    expect(window.location.pathname + window.location.search).toBe('/o/tuul/tms/bookings?page=2');
    expect(shown()).toBe('/tms/bookings?page=2');
  });

  it('opens the workspace’s home by its whole address', async () => {
    await open('/o/tuul');
    await click('button[value="push"]');

    expect(shown()).toBe('/');
  });

  it.each(['/o/gobi/tms/bookings', '/profile/notifications'])(
    'loads %s, outside the workspace, as a page',
    async (address) => {
      const load = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);

      await open(address);
      await click('button[value="push"]');

      expect(load).toHaveBeenCalledWith(address);
      expect(shown()).toBe('/tms/tours/new');
    },
  );
});
