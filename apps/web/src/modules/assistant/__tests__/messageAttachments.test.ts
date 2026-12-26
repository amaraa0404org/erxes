// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, expect, it } from 'vite-plus/test';
import { MessageAttachments } from '../MessageAttachments';

const container = document.createElement('div');
let root: Root | null = null;

beforeAll(async () => {
  await import('~/i18n');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  act(() => root?.unmount());
});

it('names the pages of a scan the assistant could not read', () => {
  const scan = { id: 'f1', name: 'scan.pdf', contentType: 'application/pdf', size: 125_000 };

  const files = [
    { ...scan, unreadPages: '3, 9–20' },
    { ...scan, id: 'f2' },
  ];

  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(MessageAttachments, { parts: [{ type: 'data-files', data: { files } }] }),
    ),
  );

  const [unread, whole] = [...container.querySelectorAll('li')].map((card) => card.textContent);

  expect(unread).toContain('Pages not read: 3, 9–20');
  expect(whole).toContain('PDF · 122 KB');
  expect(whole).not.toContain('not read');
});
