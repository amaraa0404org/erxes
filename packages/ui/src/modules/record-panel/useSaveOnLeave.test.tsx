// @vitest-environment happy-dom
import { act, useState } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { setupDomRender } from '../../lib/render-in-dom';
import { useSaveOnLeave } from './useSaveOnLeave';

const render = setupDomRender();

const Description = ({ onSave }: { onSave: (value: string) => void }) => {
  const { containerRef, onChange } = useSaveOnLeave({ value: 'Saved', onSave });

  return (
    <div ref={containerRef}>
      <textarea defaultValue="Saved" onInput={(event) => onChange(event.currentTarget.value)} />
    </div>
  );
};

/** A page that closes without a press or a new focus, as Back on the keyboard does. */
const Page = ({ onSave }: { onSave: (value: string) => void }) => {
  const [open, setOpen] = useState(true);

  return (
    <>
      {open && <Description onSave={onSave} />}
      <button type="button" onClick={() => setOpen(false)}>
        Back
      </button>
    </>
  );
};

const send = (target: Element | null, event: Event) =>
  act(() => {
    target?.dispatchEvent(event);
  });

const close = (container: HTMLElement) =>
  send(container.querySelector('button'), new Event('click', { bubbles: true }));

const pressOutside = () => send(document.body, new Event('pointerdown', { bubbles: true }));

const type = (container: HTMLElement, text: string) => {
  const field = container.querySelector('textarea');

  if (!field) throw new Error('no field');

  field.focus();
  field.value = text;
  send(field, new Event('input', { bubbles: true }));
};

describe('useSaveOnLeave', () => {
  it('saves once when you press outside, not while typing', () => {
    const onSave = vi.fn<(value: string) => void>();
    const container = render(<Description onSave={onSave} />);

    type(container, 'Typed');
    expect(onSave).not.toHaveBeenCalled();

    pressOutside();
    pressOutside();
    expect(onSave.mock.calls).toEqual([['Typed']]);
  });

  it('saves what was typed when its page closes without a click', () => {
    const onSave = vi.fn<(value: string) => void>();

    const container = render(<Page onSave={onSave} />);

    type(container, 'Typed');
    close(container);
    expect(container.querySelector('textarea')).toBeNull();
    expect(onSave.mock.calls).toEqual([['Typed']]);
  });

  it('saves nothing when its page closes unchanged', () => {
    const onSave = vi.fn<(value: string) => void>();

    close(render(<Page onSave={onSave} />));
    expect(onSave).not.toHaveBeenCalled();
  });
});
