import type { PersonalIdentity } from '@erxes/core-contract';
import { IconBuilding, IconChevronRight, IconUserCircle } from '@tabler/icons-react';
import { Avatar, Button, Input, Label, Spinner, useToast } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { usePersonalSave } from './personalSave';
import { ProfileCard, ProfileSection } from './ProfileSection';

/** Name and time zone, saved together; the sign-in email shows but is not changed here. */
const IdentityCard = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const save = usePersonalSave();
  const ids = { name: useId(), email: useId(), zone: useId(), emailNote: useId() };
  const shown = person.fullName || person.email;

  return (
    <ProfileCard title={t('identity')} description={t('identityHelp')}>
      <div className="flex items-center gap-3">
        <Avatar size="xl" className="size-12" aria-hidden>
          <Avatar.Fallback>{shown.charAt(0).toUpperCase()}</Avatar.Fallback>
        </Avatar>
        <div className="grid min-w-0">
          <span className="truncate font-medium">{shown}</span>
          <span className="truncate text-sm text-muted-foreground">{person.email}</span>
        </div>
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const name = data.get('name');
          const zone = data.get('timezone');

          if (typeof name !== 'string' || typeof zone !== 'string') return;

          save.mutate(
            { fullName: name, timezone: zone || null },
            { onSuccess: () => toast({ title: t('saved') }) },
          );
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={ids.name}>{t('name')}</Label>
          <Input
            id={ids.name}
            required
            name="name"
            defaultValue={person.fullName ?? ''}
            autoComplete="name"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.email}>{t('email')}</Label>
          <Input
            id={ids.email}
            type="email"
            autoComplete="email"
            value={person.email}
            aria-describedby={ids.emailNote}
            readOnly
          />
          <p id={ids.emailNote} className="text-xs text-muted-foreground">
            {t('emailNote')}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.zone}>{t('timezone')}</Label>
          <Input
            id={ids.zone}
            name="timezone"
            defaultValue={person.timezone ?? ''}
            placeholder="Asia/Ulaanbaatar"
          />
        </div>
        <div className="flex justify-end border-t pt-4">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner size="sm" />}
            {t('save')}
          </Button>
        </div>
      </form>
    </ProfileCard>
  );
};

/** The workspaces the person is in, at a glance, and the way to manage them. */
const WorkspacesSummary = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const { organizations } = person;

  return (
    <ProfileCard
      title={t('spaces')}
      description={t('spacesCount', { count: organizations.length })}
      actions={
        <Button variant="outline" size="sm" render={<Link to={paths.personal.workspaces} />}>
          {t('manage')}
          <IconChevronRight />
        </Button>
      }
    >
      {organizations.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {organizations.map(({ orgId, name }) => (
            <li key={orgId} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
              <WorkspaceBadge name={name} />
              <span className="max-w-48 truncate">{name}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <IconBuilding className="size-4" />
          {t('emptyHelp')}
        </p>
      )}
    </ProfileCard>
  );
};

/** `/profile`: who the person is across workspaces. */
export const AccountPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <ProfileSection
      to={paths.personal.root}
      title={t('profile')}
      icon={IconUserCircle}
      help={t('profileHelp')}
    >
      <IdentityCard person={person} />
      <WorkspacesSummary person={person} />
    </ProfileSection>
  );
};
