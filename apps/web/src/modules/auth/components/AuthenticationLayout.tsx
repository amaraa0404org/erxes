import { LANGUAGES, Select } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { SplitFrame } from '~/components/SplitFrame';
import { useSetupStatus } from '../session';
import { FieldSizeContext } from './fieldSize';
import { WorkspacesPreview } from './WorkspacesPreview';

/** The page's language, before anybody signs in. */
const LanguagePicker = () => {
  const { t, i18n } = useTranslation('organization');
  const current = LANGUAGES.find(({ code }) => code === i18n.language) ?? LANGUAGES[0];

  return (
    <div className="col-start-2 row-start-1 justify-self-end rounded-md bg-background @3xl:col-start-3">
      <Select value={current.code} onValueChange={(code) => void i18n.changeLanguage(code)}>
        <Select.Trigger aria-label={t('language')} className="w-auto">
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
    </div>
  );
};

/** A page outside the app: what it asks for, and erxes beside it. */
export const AuthenticationLayout = ({ children }: { children: ReactNode }) => {
  const { t } = useAuthWords();
  const multiOrg = useSetupStatus(true).data?.multiOrg;

  return (
    <SplitFrame
      headline={multiOrg ? t('workspace-title') : t('banner-title')}
      aside={<WorkspacesPreview />}
      header={<LanguagePicker />}
    >
      <main className="m-auto flex w-full max-w-sm flex-col gap-8 px-4 py-10 sm:px-0">
        <FieldSizeContext value="xl">{children}</FieldSizeContext>
      </main>
    </SplitFrame>
  );
};
