import { type ChangeEvent, type ClipboardEvent, type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const EmailAddress = z.email();
const SEPARATORS = /[\s,;]+/;
const ENDS_AN_EMAIL = new Set([',', ';', ' ', 'Enter']);

/** The emails typed or pasted so far, each a chip, and the text still being typed. */
export const useEmailChips = () => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const [emails, setEmails] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  /** Turns the text's emails into chips; what isn't one stays to be fixed. All chips when none did. */
  const add = (value: string): string[] | null => {
    const typed = [...new Set(value.split(SEPARATORS).filter(Boolean))];
    const wrong = typed.filter((email) => !EmailAddress.safeParse(email).success);
    const fresh = typed.filter((email) => !wrong.includes(email) && !emails.includes(email));
    const all = [...emails, ...fresh];
    const repeated = typed.length > 0 && !fresh.length && !wrong.length;

    setEmails(all);
    setText(wrong.join(' '));
    setError((wrong.length && t('invalid')) || (repeated && t('added')) || '');

    return wrong.length ? null : all;
  };

  const remove = (gone: string[]) =>
    setEmails((current) => current.filter((email) => !gone.includes(email)));

  return {
    emails,
    text,
    error,
    empty: !emails.length && !text.trim(),
    /** Every email to invite, the one still in the field too; null while one there is wrong. */
    collect: () => add(text),
    remove,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (!ENDS_AN_EMAIL.has(event.key) || (event.key === 'Enter' && !text.trim())) return;

      event.preventDefault();
      add(text);
    },
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;

      setError('');

      // A phone's keyboard sends no key for a comma or a space, only the text.
      if (SEPARATORS.test(value.trimStart())) add(value);
      else setText(value);
    },
    onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
      const pasted = event.clipboardData.getData('text');

      if (!SEPARATORS.test(pasted.trim())) return;

      event.preventDefault();
      add(`${text} ${pasted}`);
    },
  };
};

export type EmailChips = ReturnType<typeof useEmailChips>;
