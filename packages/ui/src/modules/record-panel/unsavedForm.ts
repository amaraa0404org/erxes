import { createContext, useContext, useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirm } from '../../hooks/use-confirm';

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

/** Asks before what was typed in the panel is dropped, then goes on. */
export const useDiscardConfirm = () => {
  const { t } = useTranslation('common', { keyPrefix: 'form' });
  const { confirm } = useConfirm();

  return (then: () => void) =>
    void confirm({
      message: t('discard-title', 'Discard this draft?'),
      options: {
        description: t('discard-description', 'What you typed here is not saved.'),
        okLabel: t('discard', 'Discard'),
        cancelLabel: t('keep-editing', 'Keep editing'),
        variants: { ok: 'destructive' },
      },
    }).then(then);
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

/**
 * What was typed in the form under `bodyRef`, whatever its controls: `differs()` while a field
 * holds something else than before the member came to it, and `forget()` once they let it go.
 */
export const useTyped = (bodyRef: React.RefObject<HTMLElement | null>) => {
  const before = useRef(new Map<HTMLElement, string>());

  useEffect(() => {
    const body = bodyRef.current;
    const fields = before.current;

    const remember = (event: Event) => {
      const field = fieldOf(event);

      if (field && !fields.has(field)) fields.set(field, contentOf(field));
    };

    // A field filled without either event before it, as by a password manager, was empty.
    const onInput = (event: Event) => {
      const field = fieldOf(event);

      if (field && !fields.has(field)) fields.set(field, '');
    };

    body?.addEventListener('focusin', remember);
    body?.addEventListener('beforeinput', remember);
    body?.addEventListener('input', onInput);

    return () => {
      body?.removeEventListener('focusin', remember);
      body?.removeEventListener('beforeinput', remember);
      body?.removeEventListener('input', onInput);
    };
  }, [bodyRef]);

  return {
    differs: () =>
      [...before.current].some(
        ([field, content]) => field.isConnected && contentOf(field) !== content,
      ),
    forget: () => before.current.clear(),
  };
};
