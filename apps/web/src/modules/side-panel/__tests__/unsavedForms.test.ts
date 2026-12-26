// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { losesChanges } from '~/lib/useLeaveWarning';
import { SidePanelLayout } from '../SidePanelLayout';
import { useSidePanel } from '../useSidePanel';

let root: Root | undefined;

/** The panel as the page sees it, after the last render. */
const seen: { panel?: ReturnType<typeof useSidePanel> } = {};

const panel = () => {
  if (!seen.panel) throw new Error('The panel is not drawn');

  return seen.panel;
};

const Page = () => {
  const now = useSidePanel();

  useEffect(() => {
    seen.panel = now;
  });

  return createElement(SidePanelLayout);
};

const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async () => Response.json({ data: [] }));
  await i18nReady;
});

beforeEach(async () => {
  window.history.replaceState(null, '', '/contacts/customers');

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(BrowserRouter, null, createElement(NuqsAdapter, null, createElement(Page))),
      ),
    );
  });
  await act(async () => panel().openNewRecord('core:customer'));
  await vi.waitFor(() => {
    if (!firstName()) throw new Error('The form is not drawn');
  });
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

const firstName = () => document.querySelector<HTMLInputElement>('input[name="firstName"]');

const type = (value: string) =>
  act(async () => {
    const input = firstName();

    input?.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input?.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

const question = () => document.querySelector('[role="alertdialog"]');

const answer = async (label: string) => {
  const button = [...(question()?.querySelectorAll('button') ?? [])].find(
    ({ textContent }) => textContent === label,
  );

  await act(async () => button?.click());
  await settled();
};

const another = { contentType: 'core:company', contentId: 'c1' };

describe('the side panel, with a new customer half typed', () => {
  it('closes at once while nothing was typed', async () => {
    await act(async () => panel().close());
    expect(question()).toBeNull();
    expect(panel().open).toBe(false);
  });

  it('asks before it closes, and keeps what was typed when told to', async () => {
    await type('Bat');
    expect(losesChanges()).toBe(true);
    await act(async () => panel().close());
    expect(panel().open).toBe(true);
    await answer('Keep editing');
    expect(firstName()?.value).toBe('Bat');
    await act(async () => panel().close());
    await answer('Discard');
    expect(panel().open).toBe(false);
    expect(losesChanges()).toBe(false);
  });

  it('asks before another record takes its place', async () => {
    await type('Bat');
    await act(async () => panel().openRecord(another));
    expect(firstName()?.value).toBe('Bat');
    await answer('Discard');
    expect(panel().record).toEqual(another);
  });

  it('asks nothing when another record opens on top, nor on the way back to it', async () => {
    await type('Bat');
    await act(async () => panel().openRecord(another, { stack: true }));
    expect(question()).toBeNull();
    expect(panel().record).toEqual(another);
    await act(async () => panel().back());
    expect(question()).toBeNull();
    expect(firstName()?.value).toBe('Bat');
  });
});
