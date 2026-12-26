import { createContext, useContext, useEffect, useEffectEvent, useRef } from 'react';

/** Adds a check to the panel's: whether a form in it holds something not saved. Returns its removal. */
type AddUnsavedForm = (isUnsaved: () => boolean) => () => void;

/** The panel a form is in, which asks before dropping it; web provides it. */
export const UnsavedFormContext = createContext<AddUnsavedForm | null>(null);

/**
 * Has the side panel ask before it drops this form while `isUnsaved()`. It asks when it closes
 * or opens another record. `PanelFormLayout` does it by itself; this is for a form in the panel with a Save of its own.
 */
export const useUnsavedForm = (isUnsaved: () => boolean) => {
  const add = useContext(UnsavedFormContext);
  const check = useEffectEvent(isUnsaved);

  useEffect(() => add?.(() => check()), [add]);
};

/** The field an event is about: an input, or the editor around the caret. */
const fieldOf = ({ target }: Event) =>
  target instanceof Element
    ? target.closest<HTMLElement>('input, textarea, select, [contenteditable="true"]')
    : null;

const contentOf = (field: HTMLElement) => {
  if (field instanceof HTMLInputElement && /^(?:checkbox|radio)$/.test(field.type)) {
    return String(field.checked);
  }

  return field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement ||
    field instanceof HTMLSelectElement
    ? field.value
    : field.textContent;
};

/** What an input nobody was in before its first event held: what a click just turned over. */
const contentBefore = (field: HTMLElement) => {
  if (!(field instanceof HTMLInputElement)) return '';

  if (field.type === 'checkbox') return String(!field.checked);

  return field.type === 'radio' ? String(field.defaultChecked) : '';
};

/**
 * What was typed in the form under `bodyRef`, whatever its controls: `differs()` while a field a
 * member typed in holds something else than before. What the form fills in by itself is not typed.
 * What a Save sends is no longer unsaved from when it starts (`saving`), and what is typed
 * meanwhile is. `forget()` once the member lets it go.
 */
export const useTyped = (bodyRef: React.RefObject<HTMLElement | null>, saving: boolean) => {
  const seen = useRef(new Map<HTMLElement, { before: string; typed: boolean }>());

  useEffect(() => {
    const body = bodyRef.current;
    const fields = seen.current;

    // Again at each event until something is typed: the form may fill the field in after it got
    // the focus, and a price shows without its format while it has it.
    const remember = (event: Event) => {
      const field = fieldOf(event);

      if (field && !fields.get(field)?.typed) {
        fields.set(field, { before: contentOf(field), typed: false });
      }
    };

    const onInput = (event: Event) => {
      const field = fieldOf(event);

      if (field) {
        const before = fields.get(field)?.before ?? contentBefore(field);

        fields.set(field, { before, typed: true });
      }
    };

    // Typed and taken back is not typed, and it may get its format back now.
    const onLeave = (event: Event) => {
      const field = fieldOf(event);

      if (field && fields.get(field)?.before === contentOf(field)) fields.delete(field);
    };

    body?.addEventListener('focusin', remember);
    body?.addEventListener('beforeinput', remember);
    body?.addEventListener('input', onInput);
    body?.addEventListener('focusout', onLeave);

    return () => {
      body?.removeEventListener('focusin', remember);
      body?.removeEventListener('beforeinput', remember);
      body?.removeEventListener('input', onInput);
      body?.removeEventListener('focusout', onLeave);
    };
  }, [bodyRef]);

  useEffect(() => {
    if (!saving) return;

    const fields = seen.current;

    for (const field of fields.keys()) {
      fields.set(field, { before: contentOf(field), typed: false });
    }
  }, [saving]);

  return {
    differs: () =>
      [...seen.current].some(
        ([field, { before, typed }]) => typed && field.isConnected && contentOf(field) !== before,
      ),
    forget: () => seen.current.clear(),
  };
};
