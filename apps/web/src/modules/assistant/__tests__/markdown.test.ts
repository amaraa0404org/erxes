// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it } from 'vite-plus/test';
import { Markdown } from '../Markdown';

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

it('shows a text plain at once, and formatted when the renderer has loaded', async () => {
  const page = document.createElement('div');
  const root = createRoot(page);

  act(() => {
    root.render(createElement(Markdown, { text: 'Sales are **up**', streaming: false }));
  });

  expect(page.textContent).toBe('Sales are **up**');

  await act(async () => {
    await import('../MarkdownRenderer');
  });

  expect(page.textContent).toBe('Sales are up');
  expect(page.querySelector('[data-streamdown="strong"]')?.textContent).toBe('up');

  act(() => {
    root.unmount();
  });
});
