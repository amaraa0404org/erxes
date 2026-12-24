import { Trans } from 'react-i18next';
import { useAuthWords } from '~/modules/auth/useAuthWords';

const link = 'font-medium text-foreground underline-offset-2 hover:underline';

/** What a person agrees to by creating an account. */
export const LegalLine = () => {
  const { t } = useAuthWords();

  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      <Trans
        t={t}
        i18nKey="legal"
        defaults="By creating an account you accept the <terms>Terms of use</terms> and the <privacy>Privacy policy</privacy>."
        components={{
          terms: (
            <a
              className={link}
              href="https://erxes.io/legal/terms"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('terms-of-use')}
            </a>
          ),
          privacy: (
            <a
              className={link}
              href="https://erxes.io/legal/privacy"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('privacy-policy')}
            </a>
          ),
        }}
      />
    </p>
  );
};
