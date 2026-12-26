// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { Combobox } from '../../components/combobox';
import { Input } from '../../components/input';
import { Popover } from '../../components/popover';
import { Select } from '../../components/select';
import { setupDomRender } from '../../lib/render-in-dom';
import { Editor } from '../blocks/components/Editor';
import { PanelFormLayout, PanelFormRow } from './PanelForm';
import { PanelExpansionContext } from './panelExpansion';
import { UnsavedFormContext } from './unsavedForm';

const render = setupDomRender();

/** A required editor whose row gets an error when Save is pressed. */
const Checked = () => {
  const [error, setError] = useState<string>();

  return (
    <>
      <PanelFormRow label="Description" required error={error}>
        <Editor onChange={() => undefined} />
      </PanelFormRow>
      <button type="button" onClick={() => setError('Enter a description')}>
        Save
      </button>
    </>
  );
};

const switchRow = (props: { error?: string; hint?: string }) => (
  <PanelFormRow label="Open in a new tab" htmlFor="new-tab" {...props}>
    <input id="new-tab" type="checkbox" />
  </PanelFormRow>
);

/** Whether the row's label is cut at two lines. */
const labelClamped = (container: HTMLElement) =>
  container.querySelector('label span span')?.classList.contains('line-clamp-2');

describe('PanelFormRow', () => {
  it('names its control by the label, so a click on the label reaches it', () => {
    const container = render(switchRow({}));
    const box = container.querySelector<HTMLInputElement>('#new-tab');

    act(() => container.querySelector('label')?.click());

    expect(box?.checked).toBe(true);
    expect(container.querySelector('label')?.textContent).toBe('Open in a new tab');
  });

  it('shows its hint under the control, and the error instead once there is one', () => {
    const hinted = render(switchRow({ hint: 'Such as main or footer.' }));

    expect(hinted.textContent).toContain('Such as main or footer.');

    const failed = render(switchRow({ hint: 'Such as main or footer.', error: 'Enter a menu' }));

    expect(failed.querySelector('[role=alert]')?.textContent).toBe('Enter a menu');
    expect(failed.textContent).not.toContain('Such as main or footer.');
  });

  it('names its input by the label and marks it invalid and required, described by the error', () => {
    const container = render(
      <PanelFormRow label="Name" required error="Enter a name">
        <Input />
      </PanelFormRow>,
    );

    const input = container.querySelector('input');
    const label = document.getElementById(input?.getAttribute('aria-labelledby') ?? '');
    const message = document.getElementById(input?.getAttribute('aria-describedby') ?? '');

    expect(label?.textContent).toBe('Name *');
    expect(message?.textContent).toBe('Enter a name');
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(input?.getAttribute('aria-required')).toBe('true');
  });

  it('says a required picker is required in its description, since a button cannot be marked required', () => {
    const container = render(
      <PanelFormRow label="Owner" required error="Pick an owner">
        <Popover>
          <Combobox.Trigger>
            <Combobox.Value placeholder="Pick an owner" />
          </Combobox.Trigger>
        </Popover>
      </PanelFormRow>,
    );

    const trigger = container.querySelector('button');

    const description = (trigger?.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent);

    expect(trigger?.hasAttribute('aria-required')).toBe(false);
    expect(trigger?.getAttribute('aria-invalid')).toBe('true');
    expect(description).toEqual(['Required', 'Pick an owner']);
  });

  it('marks a required select required, as a combobox may be', () => {
    const container = render(
      <PanelFormRow label="Type" required>
        <Select value="">
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
        </Select>
      </PanelFormRow>,
    );

    const trigger = container.querySelector('[role=combobox]');

    expect(trigger?.getAttribute('aria-required')).toBe('true');
  });

  it('names a text editor by the label, with its placeholder', async () => {
    const container = render(
      <PanelFormRow label="Description" hint="Shown on the card.">
        <Editor onChange={() => undefined} placeholder="Add a description…" />
      </PanelFormRow>,
    );

    const box = await vi.waitFor(() => {
      const found = container.querySelector('[role=textbox]');

      if (!found) throw new Error('no editor yet');

      return found;
    });

    const label = document.getElementById(box.getAttribute('aria-labelledby') ?? '');
    const hint = document.getElementById(box.getAttribute('aria-describedby') ?? '');

    expect(label?.textContent).toBe('Description');
    expect(hint?.textContent).toBe('Shown on the card.');
    expect(box.hasAttribute('aria-label')).toBe(false);

    // BlockNote draws the placeholder from a style it adds to the page.
    const rules = [...document.styleSheets].flatMap((sheet) =>
      [...sheet.cssRules].map((rule) => rule.cssText),
    );

    expect(rules.join('\n')).toContain('Add a description…');
  });

  it('marks a text editor invalid, described by the error, once the row has one', async () => {
    const container = render(<Checked />);

    const box = await vi.waitFor(() => {
      const found = container.querySelector('[role=textbox]');

      if (!found) throw new Error('no editor yet');

      return found;
    });

    expect(box.getAttribute('aria-required')).toBe('true');
    expect(box.hasAttribute('aria-invalid')).toBe(false);

    act(() => container.querySelector('button')?.click());

    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Enter a description',
    );
  });

  it('cuts a long label at two lines in a side panel, and shows it whole on the record page', () => {
    expect(labelClamped(render(switchRow({})))).toBe(true);

    const page = render(
      <PanelExpansionContext.Provider value={{ expanded: true }}>
        {switchRow({})}
      </PanelExpansionContext.Provider>,
    );

    expect(labelClamped(page)).toBe(false);
  });
});

const layout = (onCancel: () => void) => (
  <form>
    <PanelFormLayout onCancel={onCancel}>
      <PanelFormRow label="Picture">
        <button type="button">Upload</button>
      </PanelFormRow>
      <PanelFormRow label="Name">
        <Input />
      </PanelFormRow>
    </PanelFormLayout>
  </form>
);

/** The form's own word on whether it holds something not saved. */
const held = { isUnsaved: () => false };

const type = (input: HTMLInputElement | null, value: string) =>
  act(() => {
    input?.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));

    if (input) input.value = value;

    input?.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

const onCancel = vi.fn<() => void>();

afterEach(() => onCancel.mockClear());

/** An edit form, as it stays open after its Save. */
interface Asking {
  saving?: boolean;
  failed?: boolean;
  kept?: boolean;
  /** The row with the field hides. */
  hidden?: boolean;
}

const asking = ({ saving, failed, kept, hidden }: Asking = {}) => (
  <UnsavedFormContext
    value={(isUnsaved) => {
      held.isUnsaved = isUnsaved;

      return () => undefined;
    }}
  >
    <PanelFormLayout onCancel={onCancel} saving={saving} failed={failed} kept={kept}>
      {!hidden && <Input name="name" defaultValue="Bat" />}
    </PanelFormLayout>
  </UnsavedFormContext>
);

/** Draws `asking` in one root, so its form stays while `saving` changes. */
const staying = () => {
  const container = document.createElement('div');
  const root = createRoot(container);

  document.body.append(container);
  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });

  const show = (props?: Asking) => act(() => root.render(asking(props)));

  show();

  return { show, input: container.querySelector('input') };
};

const escape = (input: HTMLInputElement | null) =>
  act(() => {
    input?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
  });

const question = () => document.querySelector('[role="alertdialog"]');

describe('PanelFormLayout', () => {
  it('puts the cursor in the first field it can type into', () => {
    const container = render(layout(() => undefined));

    expect(document.activeElement).toBe(container.querySelector('input'));
  });

  it('leaves on Escape while nothing was typed', () => {
    let cancelled = 0;
    const container = render(layout(() => (cancelled += 1)));
    const input = container.querySelector('input');

    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
      );
    });

    expect(cancelled).toBe(1);
  });

  describe('in a panel that asks what a form holds', () => {
    it('holds what was typed until it reads as it did before', () => {
      const input = render(asking()).querySelector('input');

      expect(held.isUnsaved()).toBe(false);
      type(input, 'Bat-Erdene');
      expect(held.isUnsaved()).toBe(true);
      type(input, 'Bat');
      expect(held.isUnsaved()).toBe(false);
    });

    it('holds nothing a Save sent, and again what is typed after it', () => {
      const { show, input } = staying();

      type(input, 'Bold');
      expect(held.isUnsaved()).toBe(true);
      show({ saving: true });
      expect(held.isUnsaved()).toBe(false);
      show();
      expect(held.isUnsaved()).toBe(false);
      type(input, 'Bold-Erdene');
      expect(held.isUnsaved()).toBe(true);
    });

    it('holds what is typed while Save is sending the rest', () => {
      const { show, input } = staying();

      type(input, 'Bold');
      show({ saving: true });
      type(input, 'Bold-Erdene');
      show();
      expect(held.isUnsaved()).toBe(true);
    });

    it('holds again what a Save that failed sent', () => {
      const { show, input } = staying();

      type(input, 'Bold');
      show({ saving: true });
      show({ failed: true });
      expect(held.isUnsaved()).toBe(true);
      type(input, 'Bat');
      expect(held.isUnsaved()).toBe(false);
      type(input, 'Bold');
      show({ saving: true, failed: true });
      expect(held.isUnsaved()).toBe(false);
      show();
      expect(held.isUnsaved()).toBe(false);
    });

    it('holds what was typed in a row that hides, until its field is drawn as it was', () => {
      const { show, input } = staying();

      type(input, 'Bold');
      show({ hidden: true });
      expect(held.isUnsaved()).toBe(true);
      show();
      expect(held.isUnsaved()).toBe(false);
    });

    it('holds nothing the form filled in by itself, also in the field with the focus', () => {
      const { input } = staying();

      act(() => input?.focus());

      if (input) input.value = 'From the server';

      expect(held.isUnsaved()).toBe(false);
      type(input, 'From the server, longer');
      expect(held.isUnsaved()).toBe(true);
      type(input, 'From the server');
      expect(held.isUnsaved()).toBe(false);
    });

    it('holds nothing when a price taken back gets its format again', () => {
      const { input } = staying();

      type(input, '1500');
      type(input, 'Bat');
      act(() => input?.blur());

      if (input) input.value = 'Bat ₮';

      expect(held.isUnsaved()).toBe(false);
    });

    it('asks nothing of its own while the form keeps a draft', () => {
      const { show, input } = staying();

      show({ kept: true });
      type(input, 'Bold');
      expect(held.isUnsaved()).toBe(false);
      escape(input);
      expect(question()).toBeNull();
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it('holds nothing once Cancel let it go', () => {
      const container = render(asking());

      type(container.querySelector('input'), 'Bold');
      expect(held.isUnsaved()).toBe(true);
      act(() => container.querySelector('button')?.click());
      expect(held.isUnsaved()).toBe(false);
    });
  });
});
