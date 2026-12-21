import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  IconKey,
  IconLogout,
  IconShieldCheck,
  IconShieldLock,
  IconUserCheck,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, cn, Input, Label, Spinner, useToast } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { SessionProvider, useSessionQuery } from '~/modules/auth/session';
import { SecurityControls } from '~/modules/settings/profile/SecuritySettingsPage';
import { FactorControls } from '~/modules/settings/profile/TwoFactorSection';
import { AccountActivityCard } from './AccountActivityCard';
import { AuthorizedAppsCard } from './AuthorizedAppsCard';
import { PROFILE_SURFACE, ProfileCard, ProfileSection } from './ProfileSection';

/** At-a-glance security status strip: how the person signs in and whether 2FA is enabled. */
const SecurityOverview = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className={cn(PROFILE_SURFACE, 'flex items-center gap-3 p-4')}>
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground"
        >
          <IconUserCheck className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('signInTypeLabel')}</p>
          <p className="truncate text-sm font-medium">
            {person.independent ? t('signInIndependent') : t('signInWorkspace')}
          </p>
        </div>
        <Badge variant={person.independent ? 'default' : 'secondary'}>
          {person.independent ? t('independentBadge') : t('workspaceBadge')}
        </Badge>
      </div>
      <div className={cn(PROFILE_SURFACE, 'flex items-center gap-3 p-4')}>
        <span
          aria-hidden
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg border',
            person.twoFactor
              ? 'border-success/25 bg-success/10 text-success-text'
              : 'border-border/70 bg-muted/60 text-muted-foreground',
          )}
        >
          <IconShieldCheck className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs text-muted-foreground">{t('twoFactorLabel')}</p>
          <p className="truncate text-sm font-medium">
            {person.twoFactor ? t('twoFactorOn') : t('twoFactorOff')}
          </p>
        </div>
        <Badge variant={person.twoFactor ? 'success' : 'secondary'}>
          {person.twoFactor ? t('on') : t('off')}
        </Badge>
      </div>
    </div>
  );
};

/**
 * The current password and a new one. `upgrade` turns a workspace sign-in into the person's
 * own, which starts a new session, so the page loads again.
 */
const PasswordForm = ({
  upgrade = false,
  onCancel,
}: {
  upgrade?: boolean;
  onCancel?: () => void;
}) => {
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
      </div>
      <ErrorLine error={change.error} />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={change.isPending}>
            {t('cancel')}
          </Button>
        )}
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
      tone="accent"
      icon={IconKey}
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
      {open && (
        <div className="border-t border-primary/15 pt-4">
          <PasswordForm upgrade onCancel={() => setOpen(false)} />
        </div>
      )}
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

/** The person's own sign-in: password, two-factor and sessions. */
const IndependentSecurity = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <>
      <ProfileCard icon={IconKey} title={t('changePassword')} description={t('securityHelp')}>
        <PasswordForm />
      </ProfileCard>
      {/* Two-factor sign-in titles itself. */}
      <section className={cn(PROFILE_SURFACE, 'p-5')}>
        <FactorControls enabled={person.twoFactor} account />
      </section>
      <AccountActivityCard />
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
      <SecurityOverview person={person} />
      {person.independent ? (
        <IndependentSecurity person={person} />
      ) : (
        <>
          {person.canCreate && <UpgradeCard email={person.email} />}
          <MemberSecurity />
        </>
      )}
      <AuthorizedAppsCard />
    </ProfileSection>
  );
};
