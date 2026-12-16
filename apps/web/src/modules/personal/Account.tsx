import { type PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Input, themeState, ThemeOption } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { SessionProvider, useSessionQuery } from '~/modules/auth/session';
import { paths } from '~/lib/paths';
import { FactorControls } from '~/modules/settings/profile/TwoFactorSection';
import { SecurityControls } from '~/modules/settings/profile/SecuritySettingsPage';

export const useSave = () => {
  const client = useQueryClient();

  return useMutation(
    orpc.personal.update.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.personal.get.key() }),
    }),
  );
};

export const Account = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const save = useSave();

  return (
    <form
      className="grid gap-5 rounded-xl border p-5 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = data.get('name');
        const zone = data.get('timezone');

        if (typeof name !== 'string' || typeof zone !== 'string') return;
        save.mutate({
          fullName: name,
          timezone: zone || null,
        });
      }}
    >
      <label className="grid gap-2 text-sm font-medium">
        {t('name')}
        <Input required name="name" defaultValue={person.fullName ?? ''} autoComplete="name" />
      </label>
      <label className="grid gap-2 text-sm font-medium">
        {t('email')}
        <Input type="email" autoComplete="email" value={person.email} readOnly />
      </label>
      <label className="grid gap-2 text-sm font-medium">
        {t('timezone')}
        <Input
          name="timezone"
          defaultValue={person.timezone ?? ''}
          placeholder="Asia/Ulaanbaatar"
        />
      </label>
      <ErrorLine error={save.error} />
      <div className="flex items-center gap-3 border-t pt-4">
        <Button type="submit" disabled={save.isPending}>
          {t('save')}
        </Button>
        {save.isSuccess && <output className="text-sm text-muted-foreground">{t('saved')}</output>}
      </div>
    </form>
  );
};

export const Choices = <T extends string>({
  label,
  values,
  current,
  onChange,
}: {
  label: string;
  values: readonly T[];
  current: string;
  onChange: (value: T) => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((value) => (
          <Button
            type="button"
            key={value}
            aria-pressed={current === value}
            variant={value === current ? 'default' : 'outline'}
            size="sm"
            onClick={() => onChange(value)}
          >
            {t(value, { defaultValue: value })}
          </Button>
        ))}
      </div>
    </fieldset>
  );
};

export const Preferences = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');
  const [theme, setTheme] = useAtom(themeState);
  const save = useSave();

  return (
    <div className="grid gap-6 rounded-xl border p-5">
      <Choices
        label={t('language')}
        values={['en', 'mn'] as const}
        current={person.language ?? i18n.language}
        onChange={(language) =>
          save.mutate({ language }, { onSuccess: () => void i18n.changeLanguage(language) })
        }
      />
      <Choices
        label={t('theme')}
        values={ThemeOption.options}
        current={theme}
        onChange={setTheme}
      />
      <Choices
        label={t('layout')}
        values={['default', 'notch', 'sidebar'] as const}
        current={person.appearance.layout}
        onChange={(layout) => save.mutate({ appearance: { layout } })}
      />
      <Choices
        label={t('position')}
        values={['start', 'end'] as const}
        current={person.appearance.navPosition}
        onChange={(navPosition) => save.mutate({ appearance: { navPosition } })}
      />
      {(['notifyByEmail', 'notifyInBrowser'] as const).map((key) => (
        <div key={key} className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
          {t(key)}
          <Button
            size="sm"
            variant="outline"
            aria-pressed={person[key]}
            disabled={save.isPending}
            onClick={() => save.mutate({ [key]: !person[key] })}
          >
            {person[key] ? t('on') : t('off')}
          </Button>
        </div>
      ))}
      <ErrorLine error={save.error} />
    </div>
  );
};

const PersonalPassword = ({ upgrade = false }: { upgrade?: boolean }) => {
  const { t } = useTranslation('personal');
  const [currentPassword, current] = useState('');
  const [newPassword, next] = useState('');

  const change = useMutation(
    orpc.personal.password.mutationOptions({
      onSuccess: () => {
        if (upgrade) return window.location.reload();
        current('');
        next('');
      },
    }),
  );

  return (
    <form
      className="grid gap-5 rounded-xl border p-5"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate({ currentPassword, newPassword });
      }}
    >
      <label className="grid gap-2 text-sm">
        {t('current')}
        <Input
          required
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => current(event.target.value)}
        />
      </label>
      <label className="grid gap-2 text-sm">
        {t('new')}
        <Input
          required
          minLength={8}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => next(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={change.isPending}>
        {upgrade ? t('upgrade') : t('changePassword')}
      </Button>
      <ErrorLine error={change.error} />
      {change.isSuccess && <output>{t('saved')}</output>}
    </form>
  );
};

const MemberSecurity = () => {
  const session = useSessionQuery();

  if (session.isError) return <ErrorLine error={session.error} />;

  return session.data ? (
    <SessionProvider session={session.data}>
      <SecurityControls />
    </SessionProvider>
  ) : null;
};

const MemberSignIn = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <>
      {person.canCreate && (
        <details className="space-y-3 rounded-xl border p-4 text-sm">
          <summary className="cursor-pointer font-medium">{t('upgrade')}</summary>
          <p className="text-muted-foreground">{t('upgradeHelp', { email: person.email })}</p>
          <PersonalPassword upgrade />
        </details>
      )}
      <MemberSecurity />
    </>
  );
};

export const Security = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'profile' });

  const signOut = useMutation(
    orpc.personal.endSessions.mutationOptions({
      onSuccess: () => window.location.assign(paths.home),
    }),
  );

  if (!person.independent) return <MemberSignIn person={person} />;

  return (
    <div className="space-y-5">
      <PersonalPassword />
      <div className="rounded-xl border p-5">
        <FactorControls enabled={person.twoFactor} account />
      </div>
      <div className="grid gap-3 rounded-xl border p-5">
        <p className="text-sm text-muted-foreground">{t('sign-out-everywhere-description')}</p>
        <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          {t('sign-out-everywhere')}
        </Button>
        <ErrorLine error={signOut.error} />
      </div>
    </div>
  );
};
