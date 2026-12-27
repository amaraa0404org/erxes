// @vitest-environment happy-dom
import type { ExchangeRate } from '@erxes/core-contract';
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { AT, press } from './employee';
import { mount, setUpSettings, unmount } from './settingsHarness';

const organization = { currency: 'USD', currencies: ['MNT'] };

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({ organization }),
}));

const sent: string[] = [];

const SAME: ExchangeRate = {
  id: 'rate-1',
  date: '2026-12-26',
  mainCurrency: 'USD',
  rateCurrency: 'USD',
  rate: 3615,
  createdAt: AT,
  updatedAt: AT,
};

beforeAll(async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(`${request.method} ${new URL(request.url).pathname}`);

    return Response.json(SAME);
  });
  await import('../exchange-rates/ExchangeRateSheet');
}, 30_000);

beforeEach(() => {
  sent.length = 0;
  organization.currencies = ['MNT'];
});

afterEach(unmount);

const open = async (rate: ExchangeRate | null) => {
  const { ExchangeRateSheet } = await import('../exchange-rates/ExchangeRateSheet');

  await mount(
    '/settings/exchange-rates',
    '',
    createElement(ExchangeRateSheet, { rate, open: true, onOpenChange: () => undefined }),
  );
  await vi.waitFor(() => expect(text()).toContain('Rate Currency'));
};

const text = () => document.body.textContent;

describe('an exchange rate', () => {
  it('needs two different currencies, said in the form before anything is sent', async () => {
    await open(SAME);
    await press('Save');

    await vi.waitFor(() => expect(text()).toContain('Choose a currency other than the main one'));
    expect(sent).toEqual([]);
  });

  it('shows what the number means around it', async () => {
    await open({ ...SAME, mainCurrency: 'MNT' });

    await vi.waitFor(() => {
      const rate = document.querySelector('input[placeholder="0.00"]');

      expect(rate?.parentElement?.textContent).toBe('1 USD =MNT');
    });
  });

  it('says where to add a currency when the organisation has one', async () => {
    organization.currencies = [];
    await open(null);

    expect(text()).toContain('Add another currency or change the main one first.');
  });
});
