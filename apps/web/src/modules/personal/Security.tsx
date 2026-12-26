import { SECURITY_START } from '@erxes/core-contract/workspacePaths';
import { IconShieldLock } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { LoadPage } from '~/components/FullScreen';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useSetupStatus } from '~/modules/auth/session';
import { SecurityPanel } from '~/modules/security/SecurityPanel';
import { CameFrom } from './cameFrom';
import { ProfileSection } from './ProfileSection';

/**
 * `/profile/security`: how the person signs in, what guards it, and where it was used. Where
 * people sign in at a server of its own, their account is there, and so is this page.
 */
export const SecurityPage = () => {
  const { t, i18n } = useTranslation('personal');
  const setup = useSetupStatus(true);
  const location = useLocation();

  if (setup.data?.signInPage) {
    const back = CameFrom.safeParse(location.state).data?.from ?? paths.personal.root;

    return (
      <LoadPage
        href={`${SECURITY_START}?${new URLSearchParams({ back, lang: i18n.language }).toString()}`}
      />
    );
  }

  return (
    <ProfileSection to={paths.personal.security} title={t('security')} icon={IconShieldLock}>
      <QueryState query={setup}>{() => <SecurityPanel owner="personal" />}</QueryState>
    </ProfileSection>
  );
};
