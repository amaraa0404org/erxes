// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vite-plus/test';
import { HostedPluginPage } from '../HostedPluginPage';

vi.mock('~/modules/auth/session', () => ({
  useSession: () => ({
    organization: { id: 'acme-0001', timezone: 'Asia/Ulaanbaatar' },
    preferences: { theme: 'light' },
  }),
}));

it('tells the frame which workspace it is in, before any token', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);

  const element = createElement(HostedPluginPage, {
    name: 'visits',
    title: 'Visits',
    screens: {
      url: 'https://runtime.test/ui/visits/abc/',
      pages: [{ path: 'all', title: 'Visits', icon: 'map-pin' }],
    },
  });

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(
          MemoryRouter,
          { initialEntries: ['/visits/all'] },
          createElement(Routes, null, createElement(Route, { path: '/visits/*', element })),
        ),
      ),
    ),
  );

  expect(container.querySelector('iframe')?.getAttribute('src')).toBe(
    'https://runtime.test/ui/visits/abc/#acme-0001',
  );
  act(() => root.unmount());
});
