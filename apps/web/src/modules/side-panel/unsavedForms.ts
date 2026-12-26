import { useDiscardConfirm } from 'erxes-ui';

/** Where a form is when its record is on a page of its own instead of in the panel. */
export const RECORD_PAGE = 'page';

/** The forms open in records, by the panel path of the record each is in. */
const forms = new Map<symbol, { path: string; isUnsaved: () => boolean }>();

/** For `UnsavedFormContext`, around the record at `path`. */
export const unsavedFormsAt = (path: string) => (isUnsaved: () => boolean) => {
  const form = Symbol(path);

  forms.set(form, { path, isUnsaved });

  return () => void forms.delete(form);
};

/** Whether a form in any record holds something not saved. */
export const hasUnsavedForm = () => [...forms.values()].some(({ isUnsaved }) => isUnsaved());

/** The records at `paths` were saved or are let go: leaving them asks nothing. */
export const forgetUnsaved = (paths: (string | null)[]) => {
  for (const [form, { path }] of forms) if (paths.includes(path)) forms.delete(form);
};

/** `ask(paths, go)`: goes at once, or once the member agrees while a record at `paths` holds something not saved. */
export const useAskBeforeDrop = () => {
  const discard = useDiscardConfirm();

  return (paths: (string | null)[], go: () => void) => {
    const drops = [...forms.values()].some(
      ({ path, isUnsaved }) => paths.includes(path) && isUnsaved(),
    );

    if (!drops) {
      go();

      return;
    }

    discard(() => {
      forgetUnsaved(paths);
      go();
    });
  };
};
