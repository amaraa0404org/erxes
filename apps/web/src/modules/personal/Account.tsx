import type { PersonalIdentity } from '@erxes/core-contract';
import { IconLock, IconUserCircle } from '@tabler/icons-react';
import { Button, Input, Label, Spinner, Textarea, useFormat, useToast } from 'erxes-ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeZoneSelect } from '~/components/RegionSelect';
import { paths } from '~/lib/paths';
import { inZone } from '~/lib/timeZones';
import { AccountSnapshot, IdentityHero, WorkspacesSummary } from './AccountSummary';
import { usePersonalSave } from './personalSave';
import {
  initialLinkValues,
  linksChanged,
  linksPatch,
  ProfileLinksFields,
} from './ProfileLinksFields';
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

/** Name, time zone, locked email, phone and short bio fields. */
const CoreIdentityFields = ({
  email,
  name,
  zone,
  phone,
  bio,
  onName,
  onZone,
  onPhone,
  onBio,
}: {
  email: string;
  name: string;
  zone: string;
  phone: string;
  bio: string;
  onName: (value: string) => void;
  onZone: (value: string) => void;
  onPhone: (value: string) => void;
  onBio: (value: string) => void;
}) => {
  const { t } = useTranslation('personal');
  const ids = { name: useId(), zone: useId(), phone: useId(), bio: useId() };
  const clock = useLocalClock(zone);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={ids.name}>{t('name')}</Label>
          <Input
            id={ids.name}
            required
            name="name"
            value={name}
            onChange={(event) => onName(event.target.value)}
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
          <TimeZoneSelect id={ids.zone} value={zone} onChange={onZone} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <LockedEmailField email={email} />
        <div className="grid gap-1.5 self-start">
          <Label htmlFor={ids.phone}>{t('phone')}</Label>
          <Input
            id={ids.phone}
            type="tel"
            name="phone"
            autoComplete="tel"
            placeholder={t('phonePlaceholder')}
            value={phone}
            onChange={(event) => onPhone(event.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={ids.bio}>{t('aboutMe')}</Label>
        <Textarea
          id={ids.bio}
          name="bio"
          rows={3}
          placeholder={t('aboutMePlaceholder')}
          value={bio}
          onChange={(event) => onBio(event.target.value)}
        />
      </div>
    </>
  );
};

const useIdentityForm = (person: PersonalIdentity) => {
  const initial = {
    name: person.fullName ?? '',
    zone: person.timezone ?? '',
    phone: person.phone ?? '',
    bio: person.description ?? '',
    links: initialLinkValues(person.links),
  };

  const [name, setName] = useState(initial.name);
  const [zone, setZone] = useState(initial.zone);
  const [phone, setPhone] = useState(initial.phone);
  const [bio, setBio] = useState(initial.bio);
  const [links, setLinks] = useState(initial.links);

  const trimmedName = name.trim();

  const dirty =
    trimmedName !== initial.name.trim() ||
    zone !== initial.zone ||
    phone.trim() !== initial.phone.trim() ||
    bio.trim() !== initial.bio.trim() ||
    linksChanged(links, initial.links);

  const reset = () => {
    setName(initial.name);
    setZone(initial.zone);
    setPhone(initial.phone);
    setBio(initial.bio);
    setLinks(initial.links);
  };

  const payload = () => ({
    fullName: trimmedName,
    timezone: zone || null,
    phone: phone.trim() || null,
    description: bio.trim() || null,
    links: linksPatch(links, initial.links),
  });

  return {
    name,
    zone,
    phone,
    bio,
    links,
    trimmedName,
    dirty,
    setName,
    setZone,
    setPhone,
    setBio,
    setLinks,
    reset,
    payload,
  };
};

/** Controlled form body, keyed by saved values so fresh server data resets it cleanly. */
const IdentityForm = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const save = usePersonalSave();
  const formId = useId();
  const form = useIdentityForm(person);

  return (
    <ProfileCard
      title={t('identity')}
      description={t('identityHelp')}
      icon={IconUserCircle}
      footer={
        <IdentityFooter
          formId={formId}
          dirty={form.dirty}
          canSave={form.dirty && Boolean(form.trimmedName)}
          pending={save.isPending}
          onReset={form.reset}
        />
      }
    >
      <form
        id={formId}
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();

          if (!form.trimmedName) return;

          save.mutate(form.payload(), { onSuccess: () => toast({ title: t('saved') }) });
        }}
      >
        <CoreIdentityFields
          email={person.email}
          name={form.name}
          zone={form.zone}
          phone={form.phone}
          bio={form.bio}
          onName={form.setName}
          onZone={form.setZone}
          onPhone={form.setPhone}
          onBio={form.setBio}
        />
        <ProfileLinksFields
          values={form.links}
          onChange={(key, value) => form.setLinks((current) => ({ ...current, [key]: value }))}
        />
      </form>
    </ProfileCard>
  );
};

/** `/profile`: who the person is across workspaces. */
export const AccountPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  const formKey = [
    person.fullName ?? '',
    person.timezone ?? '',
    person.phone ?? '',
    person.description ?? '',
    JSON.stringify(person.links),
  ].join('|');

  return (
    <ProfileSection
      to={paths.personal.root}
      title={t('profile')}
      icon={IconUserCircle}
      help={t('profileHelp')}
    >
      <IdentityHero person={person} />
      <IdentityForm key={formKey} person={person} />
      <WorkspacesSummary person={person} />
      <AccountSnapshot person={person} />
    </ProfileSection>
  );
};
