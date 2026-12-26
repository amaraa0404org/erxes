import type { ReactNode } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { SplitFrame } from '~/components/SplitFrame';
import { useSetupStatus } from '../session';
import { FieldSizeContext } from './fieldSize';
import { LanguagePicker } from './LanguagePicker';
import { WorkspacesPreview } from './WorkspacesPreview';

/** A page outside the app: what it asks for, and erxes beside it. */
export const AuthenticationLayout = ({ children }: { children: ReactNode }) => {
  const { t } = useAuthWords();
  const multiOrg = useSetupStatus(true).data?.multiOrg;

  return (
    <SplitFrame
      headline={multiOrg ? t('workspace-title') : t('banner-title')}
      aside={<WorkspacesPreview />}
      header={
        <div className="col-start-2 row-start-1 justify-self-end rounded-md bg-background @3xl:col-start-3">
          <LanguagePicker />
        </div>
      }
    >
      <main className="m-auto flex w-full max-w-sm flex-col gap-8 px-4 py-10 sm:px-0">
        <FieldSizeContext value="xl">{children}</FieldSizeContext>
      </main>
    </SplitFrame>
  );
};
