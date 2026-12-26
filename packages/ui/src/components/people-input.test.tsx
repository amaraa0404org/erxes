// @vitest-environment happy-dom
import { act, useState } from 'react';
import { expect, it } from 'vite-plus/test';
import { setupDomRender } from '../lib/render-in-dom';
import { PeopleInput, type PersonOption } from './people-input';

const render = setupDomRender();

const PEOPLE: PersonOption[] = [
  { id: 'nara', name: 'Nara Bold', detail: '@nara.bold' },
  { id: 'naran', name: 'Naran Tuya', detail: '@naran.tuya', taken: 'On the team' },
  { id: 'bat', name: 'Bat Dorj', detail: '@bat.dorj' },
];

const Team = ({ onEnter }: { onEnter?: () => boolean }) => {
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [text, setText] = useState('');

  return (
    <PeopleInput
      aria-label="People"
      value={people}
      onChange={setPeople}
      options={PEOPLE.filter(
        ({ id, detail }) =>
          detail?.startsWith(`@${text}`) && !people.some((person) => person.id === id),
      )}
      text={text}
      onTextChange={setText}
      onEnter={onEnter}
      emptyText="Nobody found"
    />
  );
};

const field = () => {
  const input = document.querySelector<HTMLInputElement>('[role=combobox]');

  if (!input) throw new Error('no field');

  return input;
};

const settled = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const type = async (text: string) => {
  await act(async () => {
    const input = field();

    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
    );
  });
  await settled();
};

/** Presses a key; whether the page around may still act on it. */
const press = async (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

  await act(async () => field().dispatchEvent(event));
  await settled();

  return !event.defaultPrevented;
};

const rows = () => [...document.querySelectorAll('[role=option]')].map((row) => row.textContent);

const picked = () =>
  [...document.querySelectorAll('[aria-label^="Remove"]')].map((button) =>
    button.parentElement?.getAttribute('aria-label'),
  );

it('offers who the text finds and picks with Enter, one after another', async () => {
  render(<Team />);

  await type('na');
  expect(rows()).toEqual(['NNara Bold@nara.bold', 'NNaran Tuya@naran.tuyaOn the team']);

  await press('Enter');
  expect(picked()).toEqual(['Nara Bold']);
  expect(field().value).toBe('');

  await type('ba');
  await press('Enter');
  expect(picked()).toEqual(['Nara Bold', 'Bat Dorj']);

  await press('Backspace');
  expect(picked()).toEqual(['Nara Bold']);
});

it('leaves out whoever is taken, and says when nobody is found', async () => {
  render(<Team />);

  await type('naran');
  await press('Enter');
  expect(picked()).toEqual([]);

  await type('zoe');
  expect(rows()).toEqual([]);
  expect(document.body.textContent).toContain('Nobody found');
});

it('hands Enter to the text, then to the form, when there is nobody to pick', async () => {
  let asked = 0;

  render(
    <Team
      onEnter={() => {
        asked += 1;

        return field().value !== '';
      }}
    />,
  );

  await type('zoe');
  expect(await press('Enter')).toBe(false);

  await type('');
  expect(await press('Enter')).toBe(true);
  expect(asked).toBe(2);
});

it('closes the list with Escape and keeps the text and the people', async () => {
  render(<Team />);

  await type('na');
  await press('Enter');
  await type('ba');
  await press('Escape');

  expect(document.querySelector('[role=combobox]')?.getAttribute('aria-expanded')).toBe('false');

  // The list is shut: the next one is for the dialog around it.
  await press('Escape');

  expect(field().value).toBe('ba');
  expect(picked()).toEqual(['Nara Bold']);
});
