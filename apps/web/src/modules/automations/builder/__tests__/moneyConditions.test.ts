// @vitest-environment happy-dom
import type { ConditionGroup } from '@erxes/core-contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { ConditionsEditor } from '../ConditionsEditor';
import { eventDataFields } from '../flowChecks';
import { useTriggerText } from '../useStepText';

vi.mock('~/modules/auth/session', () => ({
  useSession: () => ({ organization: { id: 'o1', name: 'Acme', currency: 'MNT' } }),
}));

const FIELDS = eventDataFields({
  label: 'Invoice paid',
  source: 'core',
  fields: [{ key: 'amount', label: 'Amount', type: 'number', money: true }],
});

/** Over ₮50,000, as erxes keeps it. */
const OVER: ConditionGroup = {
  match: 'all',
  rules: [{ path: 'event.payload.amount', op: 'gt', value: 5_000_000 }],
};

const Trigger = () =>
  createElement(
    'p',
    null,
    JSON.stringify(
      useTriggerText(
        { kind: 'event', event: 'core.payment.paid', conditions: OVER },
        [{ type: 'core.payment.paid', label: 'Invoice paid' }],
        FIELDS,
        null,
        'UTC',
      ),
    ),
  );

let root: Root | undefined;

const show = async (node: ReactNode) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(I18nextProvider, { i18n }, node),
      ),
    ),
  );

  return container;
};

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
  vi.stubGlobal('fetch', async () => Response.json({ data: [] }));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
});

describe('a condition on an amount of money', () => {
  it('is typed in whole tögrög and saved in the smallest unit', async () => {
    const onChange = vi.fn<(next: ConditionGroup | undefined) => void>();

    const container = await show(
      createElement(ConditionsEditor, { value: OVER, onChange, extraFields: FIELDS }),
    );

    const input = await vi.waitFor(async () => {
      // The editor loads on its own.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

      const found = container.querySelector<HTMLInputElement>('input[type="number"]');

      if (!found) throw new Error('no amount input');

      return found;
    });

    expect(input.value).toBe('50000.00');

    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        '1500',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
    );

    expect(onChange).toHaveBeenLastCalledWith({
      match: 'all',
      rules: [{ path: 'event.payload.amount', op: 'gt', value: 150_000 }],
    });
  });

  it('reads as money on the trigger', async () => {
    expect((await show(createElement(Trigger))).textContent).toMatch(/Amount .*50,000/);
  });
});
