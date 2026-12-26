import type { PersonalIdentity } from '@erxes/core-contract';
import { IconUserCircle } from '@tabler/icons-react';
import { Button, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { DetailsFields } from './DetailsFields';
import { IdentityHero, WorkspacesSummary } from './AccountSummary';
import { usePersonalSave } from './personalSave';
import { ProfileLinksFields } from './ProfileLinksFields';
import { ProfileRow, ProfileSection } from './ProfileSection';
import { useIdentityForm } from './useIdentityForm';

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

        if (!form.canSave) return;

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
        <SaveBar canSave={form.canSave} pending={save.isPending} onReset={form.reset} />
      )}
    </form>
  );
};

/** `/profile`: who the person is across workspaces. */
export const AccountPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  const formKey = [
    person.fullName ?? '',
    person.username ?? '',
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
