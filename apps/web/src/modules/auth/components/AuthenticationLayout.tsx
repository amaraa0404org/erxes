import { LANGUAGES, Select } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { SplitFrame } from '~/components/SplitFrame';
import { useSetupStatus } from '../session';
import { WorkspacesPreview } from './WorkspacesPreview';

/** What erxes is, beside the form on a wide screen. */
const Pitch = () => {
  const { t } = useAuthWords();
  const multiOrg = useSetupStatus(true).data?.multiOrg;

  return (
    <div className="flex w-full max-w-sm flex-col gap-8">
      {/* White in both themes: the backdrop behind it is dark blue in both. */}
      <p className="text-2xl leading-tight font-semibold tracking-tight text-balance text-white">
        {multiOrg ? t('workspace-title') : t('banner-title')}
      </p>
      <WorkspacesPreview />
    </div>
  );
};

/** The page's language, before anybody signs in. */
const LanguagePicker = () => {
  const { t, i18n } = useTranslation('organization');
  const current = LANGUAGES.find(({ code }) => code === i18n.language) ?? LANGUAGES[0];

  return (
    <Select value={current.code} onValueChange={(code) => void i18n.changeLanguage(code)}>
      <Select.Trigger
        aria-label={t('language')}
        className="col-start-2 row-start-1 w-auto justify-self-end @3xl:col-start-3"
      >
        <Select.Value>{current.label}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {LANGUAGES.map(({ code, label }) => (
          <Select.Item key={code} value={code}>
            {label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

/** A page outside the app: what it asks for, and erxes beside it. */
export const AuthenticationLayout = ({ children }: { children: ReactNode }) => (
  <SplitFrame aside={<Pitch />} header={<LanguagePicker />}>
    <main className="m-auto flex w-full max-w-sm flex-col gap-7 px-4 py-10 sm:px-0">
      {children}
    </main>
  </SplitFrame>
);
