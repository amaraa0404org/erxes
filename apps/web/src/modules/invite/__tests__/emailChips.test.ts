// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { EmailChipsField } from '../EmailChipsField';
import { useEmailChips } from '../useEmailChips';

let root: Root;
let sent: (string[] | null)[] = [];

const Field = () => {
  const chips = useEmailChips();

  return createElement(
    'div',
    null,
    createElement(EmailChipsField, { chips, label: 'Emails' }),
    createElement('b', { onClick: () => sent.push(chips.collect()) }),
  );
};

const emails = () => [...document.querySelectorAll('li')].map((chip) => chip.textContent);

const send = () => act(async () => document.querySelector('b')?.click());

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
  await i18n.changeLanguage('en');
});

beforeEach(async () => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(createElement(I18nextProvider, { i18n }, createElement(Field))),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  sent = [];
});

const field = () => {
  const input = document.querySelector('input');

  if (!input) throw new Error('no field');

  return input;
};

const enter = (value: string) =>
  act(async () => {
    const input = field();

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

const press = (key: string) =>
  act(async () => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

const paste = (text: string) =>
  act(async () => {
    const clipboardData = new DataTransfer();

    clipboardData.setData('text', text);
    field().dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });

const problem = () => document.querySelector('p')?.textContent;

it('takes emails typed one after another, however they are separated', async () => {
  await enter('sam@acme.test,');
  await enter('mia@acme.test ');
  await enter('bold@acme.test');
  await press('Enter');

  expect(emails()).toEqual(['sam@acme.test', 'mia@acme.test', 'bold@acme.test']);
  expect(field().value).toBe('');
});

it('takes a pasted column once each and leaves what is not an email to fix', async () => {
  await enter('sam@acme.test,');
  await paste('mia@acme.test\nsam@acme.test\r\nnot-an-email; mia@acme.test');

  expect(emails()).toEqual(['sam@acme.test', 'mia@acme.test']);
  expect(field().value).toBe('not-an-email');
  expect(problem()).toBe('Enter a valid email');
});

it('says when an email is there already, and sends nothing while one is wrong', async () => {
  await enter('sam@acme.test,');
  await enter('sam@acme.test,');
  expect(problem()).toBe('Already added');
  expect(emails()).toEqual(['sam@acme.test']);

  await enter('mia@');

  await send();

  expect(sent).toEqual([null]);
  expect(field().value).toBe('mia@');
});
