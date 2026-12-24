import { useTranslation } from 'react-i18next';
import { i18n, i18nReady } from '~/i18n';

// The sign-in pages' words load beside the code that shows them, so a member who is signed in
// doesn't download them with every page, and no page shows them untranslated.
await i18nReady;

await i18n.loadNamespaces('auth');

/** The words of the sign-in, sign-up and account pages; `setup`, those of the first-run page. */
export const useAuthWords = (keyPrefix?: 'setup') => useTranslation('auth', { keyPrefix });
