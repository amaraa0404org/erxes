// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { useFilterFields } from '../useViews';

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({ organization: { currency: 'MNT' } }),
}));

const field = (path: string, label: string) => ({ path, label, type: 'text', group: 'fields' });

/** Core's own fields as the API names them, and one the organisation added. */
const FIELDS = [
  field('subject.firstName', 'First name'),
  field('subject.ownerId', 'Owner'),
  field('subject.createdAt', 'Created'),
  field('subject.company.primaryName', 'Company name'),
  field('subject.data.code', 'Loyalty code'),
];

let root: Root | undefined;

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async () => Response.json({ data: FIELDS }));
  await i18nReady;
});

afterEach(async () => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  await i18n.changeLanguage('en');
});

const Labels = () =>
  createElement(
    'p',
    null,
    useFilterFields('customer')
      .data?.map(({ label }) => label)
      .join(', '),
  );

const labelsIn = async (language: string) => {
  await i18n.changeLanguage(language);

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Labels)),
    );
  });
  await vi.waitFor(() => expect(container.textContent).not.toBe(''));

  return container.textContent;
};

describe("a contact list's filter", () => {
  it("names core's own fields in the member's language, the organisation's as written", async () => {
    expect(await labelsIn('mn')).toBe('Нэр, Хариуцагч, Үүсгэсэн, Компанийн нэр, Loyalty code');
  });

  it('keeps the English ones in English', async () => {
    expect(await labelsIn('en')).toBe('First name, Owner, Created, Company name, Loyalty code');
  });
});
