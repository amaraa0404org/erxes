import { ASSISTANT_TEXT_MAX } from '@erxes/core-contract';
import { Button, Textarea } from 'erxes-ui';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** A sent message in a box, to change its words and send it again. */
export const EditMessage = ({
  text,
  onCancel,
  onSend,
}: {
  text: string;
  onCancel: () => void;
  onSend: (text: string) => void;
}) => {
  const { t } = useTranslation('assistant');
  const [draft, setDraft] = useState(text);
  const words = draft.trim();
  const box = useRef<HTMLTextAreaElement>(null);

  // Opened by its button, which is gone: the caret goes on after the last word.
  useEffect(() => {
    box.current?.focus();
    box.current?.setSelectionRange(-1, -1);
  }, []);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();

    if (words) onSend(words);
  };

  return (
    <form onSubmit={submit} className="flex w-full flex-col items-end gap-2">
      <Textarea
        ref={box}
        aria-label={t('edit-message', 'Edit')}
        rows={3}
        maxLength={ASSISTANT_TEXT_MAX}
        value={draft}
        className="max-h-60"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            submit(event);
          }
        }}
      />
      <div className="flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!words}>
          {t('composer.send', 'Send')}
        </Button>
      </div>
    </form>
  );
};
