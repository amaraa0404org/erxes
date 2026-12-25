import type { PersonalIdentity } from '@erxes/core-contract';
import { IconClock, IconUserCircle } from '@tabler/icons-react';
import { Button, Input, Label, Textarea, useFormat, useToast } from 'erxes-ui';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeZoneSelect } from '~/components/RegionSelect';
import { paths } from '~/lib/paths';
import { inZone } from '~/lib/timeZones';
import { IdentityHero, WorkspacesSummary } from './AccountSummary';
import { usePersonalSave } from './personalSave';
import {
  initialLinkValues,
  linksChanged,
  linksPatch,
  ProfileLinksFields,
} from './ProfileLinksFields';
import { ProfileRow, ProfileSection } from './ProfileSection';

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

/** Reset and Save, over the page's foot while something isn't saved. */
const SaveBar = ({
  canSave,
  pending,
  onReset,
}: {
  canSave: boolean;
  pending: boolean;
  onReset: () => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <div
      data-save-bar
      className="sticky bottom-4 z-10 flex animate-in items-center justify-between gap-3 rounded-xl border bg-popover p-2 pl-4 shadow-lg duration-200 fade-in slide-in-from-bottom-4 motion-reduce:animate-none"
    >
      <span className="min-w-0 truncate text-sm">{t('unsavedChanges')}</span>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" variant="ghost" disabled={pending} onClick={onReset}>
          {t('reset')}
        </Button>
        <Button type="submit" disabled={!canSave} pending={pending}>
          {t('save')}
        </Button>
      </div>
    </div>
  );
};

/** A labelled field of the form; `aside` shows beside its label. */
const Field = ({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: ReactNode;
  children: (id: string) => ReactNode;
}) => {
  const id = useId();

  return (
    <div className="grid content-start gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      {children(id)}
    </div>
  );
};

/** Name, phone, time zone with the time there, and a short bio. */
const DetailsFields = ({ form }: { form: IdentityFormState }) => {
  const { t } = useTranslation('personal');
  const clock = useLocalClock(form.zone);

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label={t('name')}>
        {(id) => (
          <Input
            id={id}
            required
            name="name"
            autoComplete="name"
            value={form.name}
            onChange={(event) => form.setName(event.target.value)}
          />
        )}
      </Field>
      <Field label={t('phone')}>
        {(id) => (
          <Input
            id={id}
            type="tel"
            name="phone"
            autoComplete="tel"
            placeholder={t('phonePlaceholder')}
            value={form.phone}
            onChange={(event) => form.setPhone(event.target.value)}
          />
        )}
      </Field>
      <div className="sm:col-span-2">
        <Field
          label={t('timezone')}
          aside={
            clock && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                <IconClock aria-hidden className="size-3.5" />
                {clock}
              </span>
            )
          }
        >
          {(id) => <TimeZoneSelect id={id} value={form.zone} onChange={form.setZone} />}
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label={t('aboutMe')}>
          {(id) => (
            <Textarea
              id={id}
              name="bio"
              rows={3}
              value={form.bio}
              onChange={(event) => form.setBio(event.target.value)}
            />
          )}
        </Field>
      </div>
    </div>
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

type IdentityFormState = ReturnType<typeof useIdentityForm>;

/** Controlled form body, keyed by saved values so fresh server data resets it cleanly. */
const IdentityForm = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const save = usePersonalSave();
  const form = useIdentityForm(person);

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();

        if (!form.trimmedName) return;

        save.mutate(form.payload(), { onSuccess: () => toast({ title: t('saved') }) });
      }}
    >
      <ProfileRow title={t('identity')}>
        <DetailsFields form={form} />
      </ProfileRow>
      <ProfileRow title={t('linksTitle')}>
        <ProfileLinksFields
          values={form.links}
          onChange={(key, value) => form.setLinks((current) => ({ ...current, [key]: value }))}
        />
      </ProfileRow>
      <WorkspacesSummary person={person} />
      {form.dirty && (
        <SaveBar
          canSave={Boolean(form.trimmedName)}
          pending={save.isPending}
          onReset={form.reset}
        />
      )}
    </form>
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
      hero={<IdentityHero person={person} />}
    >
      <IdentityForm key={formKey} person={person} />
    </ProfileSection>
  );
};
