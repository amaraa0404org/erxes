// @vitest-environment happy-dom
import type { FoundPerson } from '@erxes/core-contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PeopleInput, type PersonOption } from 'erxes-ui';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { WorkspacesContext } from '~/modules/workspaces/workspaces';
import { useInvitees } from '../useInvitees';

const PEOPLE: (FoundPerson & { email: string })[] = [
  ['nara', 'nara.bold', 'Nara Bold', null] as const,
  ['naran', 'naran.tuya', 'Naran Tuya', 'active'] as const,
  ['bat', 'bat.dorj', 'Bat Dorj', 'invited'] as const,
  ['saraa', 'saraa.od', 'Saraa Od', 'disabled'] as const,
].map(([id, username, fullName, status]) => ({
  id,
  username,
  fullName,
  status,
  avatarUrl: null,
  email: `${id}@example.test`,
}));

let root: Root;
let sent: (PersonOption[] | null)[] = [];
let asked: string[] = [];

const Field = () => {
  const people = useInvitees();

  return createElement(
    'div',
    null,
    createElement(PeopleInput, { ...people.field, 'aria-label': 'People' }),
    createElement('b', { onClick: () => sent.push(people.collect()) }),
  );
};

const field = () => {
  const input = document.querySelector<HTMLInputElement>('[role=combobox]');

  if (!input) throw new Error('no field');

  return input;
};

const render = async (personal: boolean) => {
  const account = { personal, scoped: true, homeOrgId: 'o1', organizations: [], current: null };
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(
          I18nextProvider,
          { i18n },
          createElement(WorkspacesContext, { value: account }, createElement(Field)),
        ),
      ),
    ),
  );
  await vi.waitFor(() => field());
};

const chips = () =>
  [...document.querySelectorAll('[aria-label^="Remove"]')].map((button) =>
    button.parentElement?.getAttribute('aria-label'),
  );

const rows = () => [...document.querySelectorAll('[role=option]')].map((row) => row.textContent);

const problem = () => document.querySelector('p')?.textContent;

/** Lets React render for `ms`, a little at a time: `act` holds its work until each wait ends. */
const wait = async (ms: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  if (ms > 20) await wait(ms - 20);
};

const enter = async (value: string) => {
  await act(async () => {
    const input = field();

    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }),
    );
  });
  await wait(20);
};

/** Types and lets the search answer. */
const search = async (value: string) => {
  await enter(value);
  await wait(400);
};

const press = async (key: string) => {
  await act(async () =>
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
  );
  await wait(20);
};

const paste = (text: string) =>
  act(async () => {
    const clipboardData = new DataTransfer();

    clipboardData.setData('text', text);
    field().dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  });

const send = () => act(async () => document.querySelector('b')?.click());

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  // Answers as core does: a username's start, or a whole address.
  vi.stubGlobal('fetch', async (request: Request) => {
    const query = new URL(request.url).searchParams.get('query') ?? '';

    asked.push(query);

    return Response.json({
      data: PEOPLE.filter(
        ({ username, email }) => email === query || username.startsWith(query.replace(/^@/, '')),
      ).map(({ email: _hidden, ...person }) => person),
    });
  });
  await i18nReady;
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  sent = [];
  asked = [];
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('takes emails typed one after another, however they are separated, and searches for nobody', async () => {
  await render(false);

  await enter('sam@acme.test,');
  await enter('mia@acme.test ');
  await search('bold@acme.test');
  await press('Enter');

  expect(chips()).toEqual(['sam@acme.test', 'mia@acme.test', 'bold@acme.test']);
  expect(field().value).toBe('');
  expect(asked).toEqual([]);
});

it('takes a pasted column once each and leaves what is not an email to fix', async () => {
  await render(false);

  await enter('sam@acme.test,');
  await paste('Mia@acme.test\nsam@acme.test\r\nnot-an-email; mia@acme.test');

  expect(chips()).toEqual(['sam@acme.test', 'mia@acme.test']);
  expect(field().value).toBe('not-an-email');
  expect(problem()).toBe('Enter a valid email');

  await send();
  expect(sent).toEqual([null]);

  await enter('sam@acme.test,');
  expect(problem()).toBe('Already added');
});

it('finds people by username and invites the account, not an address', async () => {
  await render(true);

  await search('nar');
  expect(rows()).toEqual(['NNara Bold@nara.bold', 'NNaran Tuya@naran.tuyaOn the team']);

  await press('Enter');
  await send();

  expect(chips()).toEqual(['Nara Bold']);
  expect(sent).toMatchObject([[{ id: 'nara', name: 'Nara Bold' }]]);

  // Declined as often as they may be asked.
  await search('sar');
  expect(rows()).toEqual(['SSaraa Od@saraa.odDeclined']);

  await search('nar');
  expect(rows()).toEqual(['NNaran Tuya@naran.tuyaOn the team']);
});

it('shows whose an address is, else offers the address itself', async () => {
  await render(true);

  await search('nara@example.test');
  expect(rows()).toEqual(['NNara Bold@nara.bold']);

  await search('zoe@example.test');
  expect(rows()).toEqual(['zoe@example.test']);
  await press('Enter');

  await search('bat@example.test');
  await send();

  expect(problem()).toBe('Invited');
  expect(chips()).toEqual(['zoe@example.test']);
});

it('takes a whole username as that person, and says when it is nobody', async () => {
  await render(true);

  await search('nara.bold');
  await send();
  expect(chips()).toEqual(['Nara Bold']);

  await search('nobody.here');
  expect(document.body.textContent).toContain('Nobody found');
  await send();
  expect(problem()).toBe('Pick a person or enter an email');
  expect(sent.at(-1)).toBeNull();
});
