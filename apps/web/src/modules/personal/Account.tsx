import type { PersonalIdentity } from '@erxes/core-contract';
import { IconLock, IconUserCircle } from '@tabler/icons-react';
import { Button, Input, Label, Spinner, useFormat, useToast } from 'erxes-ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeZoneSelect } from '~/components/RegionSelect';
import { paths } from '~/lib/paths';
import { inZone } from '~/lib/timeZones';
import { AccountSnapshot, IdentityHero, WorkspacesSummary } from './AccountSummary';
import { usePersonalSave } from './personalSave';
import { ProfileCard, ProfileSection } from './ProfileSection';

/** Current time of day in `zone` formatted in the UI's language, or null when unset or invalid. */
const useLocalClock = (zone: string) => {
  const format = useFormat();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!zone) return undefined;

    const timer = window.setInterval(() => setNow(new Date()), 60_000);

    return () => window.clearInterval(timer);
  }, [zone]);

  if (!zone) return null;

  try {
    return format.time(inZone(now, zone));
  } catch {
    return null;
  }
};

/** Dirty status and Reset / Save actions anchored in the identity card footer. */
const IdentityFooter = ({
  formId,
  dirty,
  canSave,
  pending,
  onReset,
}: {
  formId: string;
  dirty: boolean;
  canSave: boolean;
  pending: boolean;
  onReset: () => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <>
      <span className="text-xs text-muted-foreground">
        {dirty ? t('unsavedChanges') : t('allChangesSaved')}
      </span>
      <div className="flex items-center gap-2">
        {dirty && (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onReset}>
            {t('reset')}
          </Button>
        )}
        <Button type="submit" form={formId} disabled={!canSave || pending}>
          {pending && <Spinner size="sm" />}
          {t('save')}
        </Button>
      </div>
    </>
  );
};

/** Read-only account email with a lock cue and explanation of how it is owned. */
const LockedEmailField = ({ email }: { email: string }) => {
  const { t } = useTranslation('personal');
  const id = useId();
  const noteId = useId();

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-1.5">
        <Label htmlFor={id}>{t('email')}</Label>
        <IconLock aria-hidden className="size-3.5 text-muted-foreground" />
      </div>
      <Input
        id={id}
        type="email"
        variant="secondary"
        autoComplete="email"
        value={email}
        aria-describedby={noteId}
        readOnly
      />
      <p id={noteId} className="text-xs text-muted-foreground">
        {t('emailNote')}
      </p>
    </div>
  );
};

/** Controlled form body, keyed by saved values so fresh server data resets it cleanly. */
const IdentityForm = ({
  initialName,
  initialZone,
  email,
}: {
  initialName: string;
  initialZone: string;
  email: string;
}) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const save = usePersonalSave();
  const ids = { name: useId(), zone: useId(), form: useId() };
  const [name, setName] = useState(initialName);
  const [zone, setZone] = useState(initialZone);

  const trimmedName = name.trim();
  const dirty = trimmedName !== initialName.trim() || zone !== initialZone;
  const clock = useLocalClock(zone);

  return (
    <ProfileCard
      title={t('identity')}
      description={t('identityHelp')}
      icon={IconUserCircle}
      footer={
        <IdentityFooter
          formId={ids.form}
          dirty={dirty}
          canSave={dirty && Boolean(trimmedName)}
          pending={save.isPending}
          onReset={() => {
            setName(initialName);
            setZone(initialZone);
          }}
        />
      }
    >
      <form
        id={ids.form}
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();

          if (!trimmedName) return;

          save.mutate(
            { fullName: trimmedName, timezone: zone || null },
            { onSuccess: () => toast({ title: t('saved') }) },
          );
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor={ids.name}>{t('name')}</Label>
            <Input
              id={ids.name}
              required
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
            />
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={ids.zone}>{t('timezone')}</Label>
              {clock && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('localTime', { time: clock })}
                </span>
              )}
            </div>
            <TimeZoneSelect id={ids.zone} value={zone} onChange={setZone} />
          </div>
        </div>
        <LockedEmailField email={email} />
      </form>
    </ProfileCard>
  );
};

/** `/profile`: who the person is across workspaces. */
export const AccountPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const initialName = person.fullName ?? '';
  const initialZone = person.timezone ?? '';

  return (
    <ProfileSection
      to={paths.personal.root}
      title={t('profile')}
      icon={IconUserCircle}
      help={t('profileHelp')}
    >
      <IdentityHero person={person} />
      <IdentityForm
        key={`${initialName}:${initialZone}`}
        initialName={initialName}
        initialZone={initialZone}
        email={person.email}
      />
      <WorkspacesSummary person={person} />
      <AccountSnapshot person={person} />
    </ProfileSection>
  );
};
