import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  IconArrowUpRight,
  IconBuilding,
  IconBuildingCommunity,
  IconLink,
  IconPlus,
  IconSettings,
  IconUnlink,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  buttonVariants,
  Empty,
  forgetWorkspaceStorage,
  IconTip,
  Input,
  Label,
  Spinner,
  useConfirm,
} from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { LinkForm } from '~/modules/workspaces/ManageWorkspacesDialog';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { workspaceAddress } from '~/modules/workspaces/workspaces';
import { PlainLink } from './personalLinks';
import { ProfileCard, ProfileSection } from './ProfileSection';

type Membership = PersonalIdentity['organizations'][number];

/** Names a new organization and opens it once it exists. */
const CreateSpace = () => {
  const { t } = useTranslation('personal');
  const id = useId();
  const [name, setName] = useState('');

  const create = useMutation(
    orpc.personal.create.mutationOptions({
      onSuccess: ({ orgId }) => window.location.assign(workspaceAddress(orgId)),
    }),
  );

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate({ name });
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{t('spaceName')}</Label>
        <Input
          id={id}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="organization"
          required
        />
      </div>
      <ErrorLine error={create.error} />
      <Button type="submit" disabled={!name.trim() || create.isPending}>
        {create.isPending && <Spinner size="sm" />}
        {t('create')}
      </Button>
    </form>
  );
};

/** One workspace: open it, its settings, and unlinking it from this account. */
const SpaceCard = ({
  membership,
  unlinkable,
  onUnlinked,
}: {
  membership: Membership;
  unlinkable: boolean;
  onUnlinked: () => void;
}) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const { orgId, name, role } = membership;
  const settingsLabel = t('configure', { name });
  const unlinkLabel = t('unlinkSpace', { name });

  const unlink = useMutation(
    orpc.personal.unlink.mutationOptions({
      onSuccess: () => {
        forgetWorkspaceStorage(orgId);
        onUnlinked();
      },
    }),
  );

  return (
    <li className="flex flex-wrap items-center gap-2 p-4">
      <a
        href={workspaceAddress(orgId)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md hover:text-primary-text"
      >
        <WorkspaceBadge name={name} size="xl" />
        <span className="truncate text-sm font-medium">{name}</span>
        <Badge variant="secondary">{role}</Badge>
      </a>
      <Button variant="outline" size="sm" render={<PlainLink to={workspaceAddress(orgId)} />}>
        {t('open')}
        <IconArrowUpRight />
      </Button>
      <IconTip label={settingsLabel}>
        <a
          href={workspaceAddress(orgId, paths.settings.general)}
          aria-label={settingsLabel}
          className={buttonVariants({ size: 'icon', variant: 'ghost' })}
        >
          <IconSettings />
        </a>
      </IconTip>
      {unlinkable && (
        <IconTip label={unlinkLabel}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={unlinkLabel}
            disabled={unlink.isPending}
            onClick={() =>
              void confirm({
                message: t('confirmUnlink', { name }),
                options: { description: t('confirmUnlinkHelp'), okLabel: t('unlink') },
              }).then(() => unlink.mutate({ organizationId: orgId }))
            }
          >
            <IconUnlink />
          </Button>
        </IconTip>
      )}
      {unlink.error && (
        <div className="w-full">
          <ErrorLine error={unlink.error} />
        </div>
      )}
    </li>
  );
};

const NoSpaces = () => {
  const { t } = useTranslation('personal');

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBuilding />
        </Empty.Media>
        <Empty.Title>{t('empty')}</Empty.Title>
        <Empty.Description>{t('emptyHelp')}</Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/** Creating a workspace or linking one the person already has a member in. */
const AddSpace = ({ person, onLinked }: { person: PersonalIdentity; onLinked: () => void }) => {
  const { t } = useTranslation('personal');
  const [mode, setMode] = useState<'create' | 'link' | ''>('');
  const toggle = (next: 'create' | 'link') => setMode(mode === next ? '' : next);

  return (
    <ProfileCard
      title={t('addSpace')}
      description={t('inviteHelp', { email: person.email })}
      actions={
        <div className="flex flex-wrap gap-2">
          {person.canCreate && (
            <Button
              size="sm"
              variant={mode === 'create' ? 'secondary' : 'default'}
              aria-expanded={mode === 'create'}
              onClick={() => toggle('create')}
            >
              <IconPlus />
              {t('create')}
            </Button>
          )}
          <Button
            size="sm"
            variant={mode === 'link' ? 'secondary' : 'outline'}
            aria-expanded={mode === 'link'}
            onClick={() => toggle('link')}
          >
            <IconLink />
            {t('link')}
          </Button>
        </div>
      }
    >
      {mode && (
        <div className="border-t pt-4">
          {mode === 'create' ? (
            <CreateSpace />
          ) : (
            <LinkForm
              onLinked={() => {
                setMode('');
                onLinked();
              }}
            />
          )}
        </div>
      )}
    </ProfileCard>
  );
};

/** `/profile/workspaces`: every workspace the person belongs to, and adding more. */
export const WorkspacesPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const client = useQueryClient();
  const refresh = () => void client.invalidateQueries({ queryKey: orpc.personal.key() });

  return (
    <ProfileSection
      to={paths.personal.workspaces}
      title={t('spaces')}
      icon={IconBuildingCommunity}
      help={t('spacesHelp')}
    >
      {person.organizations.length > 0 ? (
        <ul className="divide-y rounded-lg border bg-background">
          {person.organizations.map((membership, index) => (
            <SpaceCard
              key={membership.orgId}
              membership={membership}
              unlinkable={index > 0 || person.independent}
              onUnlinked={refresh}
            />
          ))}
        </ul>
      ) : (
        <NoSpaces />
      )}
      <AddSpace person={person} onLinked={refresh} />
    </ProfileSection>
  );
};
