import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconLogout, IconShieldLock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { FactorControls } from '~/modules/settings/profile/TwoFactorSection';
import { AccountActivityCard } from './AccountActivityCard';
import { AuthorizedAppsCard } from './AuthorizedAppsCard';
import { PasswordCard } from './PasswordCard';
import { PROFILE_SURFACE, ProfileCard, ProfileSection } from './ProfileSection';
import { SessionsCard } from './SessionsCard';
import { SignInMethodsCard } from './SignInMethodsCard';

/** Signs the person out on every device, this one too. */
const SignOutEverywhere = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });

  const signOut = useMutation(
    orpc.personal.endSessions.mutationOptions({
      onSuccess: () => window.location.assign(paths.home),
    }),
  );

  return (
    <ProfileCard
      tone="danger"
      icon={IconLogout}
      title={t('sign-out-everywhere')}
      description={t('sign-out-everywhere-description')}
      actions={
        <Button
          variant="outline"
          tone="destructive"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          <IconLogout />
          {t('sign-out-everywhere')}
        </Button>
      }
    >
      {signOut.error && <ErrorLine error={signOut.error} />}
    </ProfileCard>
  );
};

/** `/profile/security`: how the person signs in, what guards it, and where it was used. */
export const SecurityPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <ProfileSection to={paths.personal.security} title={t('security')} icon={IconShieldLock}>
      <PasswordCard person={person} />
      <SignInMethodsCard person={person} />
      {/* Two-factor sign-in titles itself. */}
      <section className={cn(PROFILE_SURFACE, 'p-5')}>
        <FactorControls enabled={person.twoFactor} account={person} />
      </section>
      <SessionsCard person={person} />
      <AuthorizedAppsCard />
      <AccountActivityCard />
      <SignOutEverywhere />
    </ProfileSection>
  );
};
