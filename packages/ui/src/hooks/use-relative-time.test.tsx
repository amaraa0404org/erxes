// @vitest-environment happy-dom
import { createInstance } from 'i18next';
import { act } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { setupDomRender } from '../lib/render-in-dom';
import { RelativeDateDisplay } from '../modules/display/components/RelativeDateDisplay';

const render = setupDomRender();
const i18n = createInstance({ lng: 'en' });

const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(async () => {
  await i18n.init();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  vi.useRealTimers();
});

it('counts on while it is on screen', () => {
  const container = render(
    <I18nextProvider i18n={i18n}>
      <RelativeDateDisplay.Value value={new Date().toISOString()} />
    </I18nextProvider>,
  );

  expect(container.textContent).toBe('less than a minute ago');

  pass(5 * 60_000);
  expect(container.textContent).toBe('5 minutes ago');

  pass(3 * 3_600_000);
  expect(container.textContent).toBe('3 hours ago');
});
