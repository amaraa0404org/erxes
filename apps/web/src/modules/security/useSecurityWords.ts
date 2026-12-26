import { useTranslation } from 'react-i18next';
import { i18n, i18nReady } from '~/i18n';

// Loads beside the page, as the sign-in pages' words do: nobody else downloads them.
await i18nReady;

await i18n.loadNamespaces('security');

/** The words of Password & security. */
export const useSecurityWords = () => useTranslation('security');
