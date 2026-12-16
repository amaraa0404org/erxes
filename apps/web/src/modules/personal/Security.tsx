import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconKey, IconLogout, IconShieldLock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, Spinner, useToast } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { SessionProvider, useSessionQuery } from '~/modules/auth/session';
import { SecurityControls } from '~/modules/settings/profile/SecuritySettingsPage';
import { FactorControls } from '~/modules/settings/profile/TwoFactorSection';
import { ProfileCard, ProfileSection } from './ProfileSection';

/**
 * The current password and a new one. `upgrade` turns a workspace sign-in into the person's
 * own, which starts a new session, so the page loads again.
 */
const PasswordForm = ({ upgrade = false }: { upgrade?: boolean }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const ids = { current: useId(), next: useId() };
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNext] = useState('');

  const change = useMutation(
    orpc.personal.password.mutationOptions({
      onSuccess: () => {
        if (upgrade) return window.location.reload();

        setCurrent('');
        setNext('');
        toast({ title: t('passwordChanged') });
      },
    }),
  );

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate({ currentPassword, newPassword });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={ids.current}>{t('current')}</Label>
        <Input
          id={ids.current}
          required
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={ids.next}>{t('new')}</Label>
        <Input
          id={ids.next}
          required
          minLength={8}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNext(event.target.value)}
        />
      </div>
      <ErrorLine error={change.error} />
      <div className="flex justify-end">
        <Button type="submit" disabled={change.isPending}>
          {change.isPending && <Spinner size="sm" />}
          {upgrade ? t('upgradeSubmit') : t('changePassword')}
        </Button>
      </div>
    </form>
  );
};

/** A workspace sign-in that can become the person's own: what it means, then the form. */
const UpgradeCard = ({ email }: { email: string }) => {
  const { t } = useTranslation('personal');
  const [open, setOpen] = useState(false);

  return (
    <ProfileCard
      title={t('upgrade')}
      description={t('upgradeHelp', { email })}
      actions={
        !open && (
          <Button variant="outline" onClick={() => setOpen(true)}>
            <IconKey />
            {t('upgradeStart')}
          </Button>
        )
      }
    >
      {open && <PasswordForm upgrade />}
    </ProfileCard>
  );
};

/** A member's own sign-in controls, from their workspace session. */
const MemberSecurity = () => {
  const session = useSessionQuery();

  if (session.isError) return <ErrorLine error={session.error} />;

  return session.data ? (
    <SessionProvider session={session.data}>
      <SecurityControls />
    </SessionProvider>
  ) : (
    <Spinner />
  );
};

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
      title={t('sign-out-everywhere')}
      description={t('sign-out-everywhere-description')}
      actions={
        <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          <IconLogout />
          {t('sign-out-everywhere')}
        </Button>
      }
    >
      <ErrorLine error={signOut.error} />
    </ProfileCard>
  );
};

/** The person's own sign-in: password, two-factor and sessions. */
const IndependentSecurity = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <>
      <ProfileCard title={t('changePassword')} description={t('securityHelp')}>
        <PasswordForm />
      </ProfileCard>
      {/* Two-factor sign-in titles itself. */}
      <section className="rounded-lg border bg-background p-4 sm:p-5">
        <FactorControls enabled={person.twoFactor} account />
      </section>
      <SignOutEverywhere />
    </>
  );
};

/** `/profile/security`. */
export const SecurityPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <ProfileSection
      to={paths.personal.security}
      title={t('security')}
      icon={IconShieldLock}
      help={t('securityPageHelp')}
    >
      {person.independent ? (
        <IndependentSecurity person={person} />
      ) : (
        <>
          {person.canCreate && <UpgradeCard email={person.email} />}
          <MemberSecurity />
        </>
      )}
    </ProfileSection>
  );
};
