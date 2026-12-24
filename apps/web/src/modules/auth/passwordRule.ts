import { useTranslation } from 'react-i18next';

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

/** What core asks of a new password, checked before it is sent. */
export const isStrongPassword = (password: string) => PASSWORD_RULE.test(password);

/** The rule in words, under the field. */
export const usePasswordRule = () =>
  useTranslation('common', { keyPrefix: 'auth' }).t(
    'password-rule',
    'At least 8 characters, with a lower-case and an upper-case letter and a digit.',
  );
