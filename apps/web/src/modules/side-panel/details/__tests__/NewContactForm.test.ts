// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';

vi.mock('~/modules/auth/session', async (original) => ({
  ...(await original<object>()),
  useSession: () => ({ organization: { currency: 'MNT' } }),
}));

let root: Root | undefined;

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  // Nothing is saved: Save stops at the form's own checks.
  vi.stubGlobal('fetch', async () => Response.json({ data: [] }));
  await i18nReady;
  await i18n.changeLanguage('mn');
});

afterAll(() => i18n.changeLanguage('en'));

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

const draw = async (form: ComponentType) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(BrowserRouter, null, createElement(NuqsAdapter, null, createElement(form))),
      ),
    );
  });

  return container;
};

const save = (container: Element) =>
  act(async () => {
    container
      .querySelector('button[type="submit"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

const type = (container: Element, name: string, value: string) =>
  act(async () => {
    const input = container.querySelector(`input[name="${name}"]`);

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });

/** Draws the new-contact form and presses Save with nothing named in. */
const saveEmpty = async (form: ComponentType) => {
  const container = await draw(form);

  await save(container);

  return container;
};

describe('a new contact’s form in Mongolian', () => {
  it('says what a customer needs in the member’s language', async () => {
    const { CustomerPanelNew } = await import('../CustomerPanelNew');
    const container = await saveEmpty(CustomerPanelNew);

    await vi.waitFor(() =>
      expect(container.textContent).toContain('Нэр, имэйл эсвэл утасны аль нэгийг бөглөнө үү'),
    );
    // The pronoun picker shows its choice in the member's language too.
    expect(container.querySelector('[aria-label="Хүйс"]')?.textContent).toBe('Тодорхойгүй');
  });

  it('says what a company needs in the member’s language', async () => {
    const { CompanyPanelNew } = await import('../CompanyPanelNew');
    const container = await saveEmpty(CompanyPanelNew);

    await vi.waitFor(() =>
      expect(container.textContent).toContain('Байгууллагын нэрийг оруулна уу'),
    );
  });
});

// The React Compiler runs on these forms here as in the build.
describe('a new record’s field that can’t be saved', () => {
  it.each([
    {
      record: 'customer',
      load: async () => (await import('../CustomerPanelNew')).CustomerPanelNew,
      name: 'firstName',
      field: 'primaryEmail',
      wrong: 'abc',
      right: 'a@b.co',
      error: 'Enter an email like name@example.com',
    },
    {
      record: 'company',
      load: async () => (await import('../CompanyPanelNew')).CompanyPanelNew,
      name: 'primaryName',
      field: 'size',
      wrong: 'abc',
      right: '12',
      error: 'Enter a whole number of people',
    },
    {
      record: 'product',
      load: async () => (await import('~/modules/products/panel/ProductPanelNew')).ProductPanelNew,
      name: 'name',
      field: 'price',
      wrong: '-5',
      right: '5',
      error: 'Enter a price, like 12.50',
    },
  ])(
    'says so on a new $record until it is mended',
    async ({ load, name, field, wrong, right, error }) => {
      await i18n.changeLanguage('en');

      const container = await draw(await load());

      await type(container, name, 'Acme');
      await type(container, field, wrong);
      await save(container);
      await vi.waitFor(() => expect(container.textContent).toContain(error));
      await type(container, field, right);
      await vi.waitFor(() => expect(container.textContent).not.toContain(error));
    },
  );
});
