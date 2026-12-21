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
const CreateSpace = ({ onCancel }: { onCancel: () => void }) => {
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
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={create.isPending}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending && <Spinner size="sm" />}
          {t('create')}
        </Button>
      </div>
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
    <li className="group flex flex-wrap items-center gap-3 p-4 transition-colors hover:bg-muted/25 sm:px-5">
      <a
        href={workspaceAddress(orgId)}
        className="flex min-w-0 flex-1 items-center gap-3.5 rounded-lg outline-none focus-visible:shadow-focus"
      >
        <WorkspaceBadge name={name} size="xl" />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold group-hover:text-primary-text">
            {name}
          </span>
          <Badge variant="secondary">{role}</Badge>
        </span>
      </a>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button variant="outline" size="sm" render={<PlainLink to={workspaceAddress(orgId)} />}>
          {t('open')}
          <IconArrowUpRight />
        </Button>
        <IconTip label={settingsLabel}>
          <a
            href={workspaceAddress(orgId, paths.settings.general)}
            aria-label={settingsLabel}
            className={buttonVariants({ size: 'icon', variant: 'ghost', tone: 'muted' })}
          >
            <IconSettings />
          </a>
        </IconTip>
        {unlinkable && (
          <IconTip label={unlinkLabel}>
            <Button
              variant="ghost"
              size="icon"
              tone="muted"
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
      </div>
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
      icon={IconPlus}
      title={t('addSpace')}
      description={t('inviteHelp', { email: person.email })}
      actions={
        <>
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
        </>
      }
    >
      {mode && (
        <div className="rounded-lg border border-border/70 bg-muted/25 p-4">
          {mode === 'create' ? (
            <CreateSpace onCancel={() => setMode('')} />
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
        <ProfileCard
          title={t('yourWorkspaces')}
          description={t('spacesCount', { count: person.organizations.length })}
          icon={IconBuilding}
          badge={<Badge variant="muted">{person.organizations.length}</Badge>}
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {person.organizations.map((membership, index) => (
              <SpaceCard
                key={membership.orgId}
                membership={membership}
                unlinkable={index > 0 || person.independent}
                onUnlinked={refresh}
              />
            ))}
          </ul>
        </ProfileCard>
      ) : (
        <NoSpaces />
      )}
      <AddSpace person={person} onLinked={refresh} />
    </ProfileSection>
  );
};
