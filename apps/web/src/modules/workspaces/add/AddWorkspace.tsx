import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconChevronRight, IconLock, IconMailShare, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { personLiveOptions } from '~/lib/live';
import { InvitationCard } from '../InvitationCard';
import { ClaimWorkspaces } from './ClaimWorkspaces';
import { CreateWorkspace } from './CreateWorkspace';
import { LockedWorkspaces } from './LockedWorkspaces';
import { useRefreshWorkspaces } from './useRefreshWorkspaces';
import { WorkspaceQuota } from './WorkspaceQuota';

type Way = 'create' | 'claim';

/** One way to add a workspace: a row that opens its form in place. */
const WayCard = ({
  icon,
  title,
  aside,
  disabled = false,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  title: string;
  aside?: ReactNode;
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) => (
  <li>
    <button
      type="button"
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
      className="flex w-full cursor-pointer items-center gap-3 p-4 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-text [&_svg]:size-4"
      >
        {icon}
      </span>
      <span
        className={cn('min-w-0 flex-1 text-sm font-medium', disabled && 'text-muted-foreground')}
      >
        {title}
      </span>
      {aside}
      {disabled ? (
        <IconLock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <IconChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90',
          )}
        />
      )}
    </button>
    {open && <div className="border-t p-4">{children}</div>}
  </li>
);

/** The invitations sent to this person's email; nothing when there are none. */
const Invited = ({ onOpen }: { onOpen: (orgId: string) => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });

  const { data: invitations = [] } = useQuery(
    orpc.personal.invitations.queryOptions({ ...personLiveOptions(['invitations']) }),
  );

  if (!invitations.length) return null;

  return (
    <section className="grid gap-2">
      <h2 className="text-sm font-medium">{t('invitations', { count: invitations.length })}</h2>
      <ul className="grid gap-2">
        {invitations.map((invitation) => (
          <li key={invitation.orgId}>
            <InvitationCard
              invitation={invitation}
              joined={false}
              onJoined={() => onOpen(invitation.orgId)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
};

/**
 * Every way into a workspace, wherever one is added: the invitations waiting, the ones to unlock,
 * a new one, and those of the person's other email. `first` opens the likeliest way at once.
 */
export const AddWorkspace = ({
  person,
  first = false,
  onOpen,
  onAdded,
}: {
  person: PersonalIdentity;
  first?: boolean;
  /** One was created, joined or unlocked: open it. */
  onOpen: (orgId: string) => void;
  /** Some came along with another email. */
  onAdded?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const refresh = useRefreshWorkspaces();
  const full = person.ownedWorkspaces >= person.workspaceLimit;
  const [way, setWay] = useState<Way | null>(first && person.canCreate && !full ? 'create' : null);
  const toggle = (next: Way) => setWay(way === next ? null : next);

  return (
    <div className="grid gap-5">
      <Invited onOpen={onOpen} />
      {person.locked.length > 0 && (
        <LockedWorkspaces workspaces={person.locked} onUnlocked={onOpen} />
      )}
      <ul className="divide-y overflow-hidden rounded-lg border">
        {person.canCreate && (
          <WayCard
            icon={<IconPlus />}
            title={t('create-title')}
            aside={<WorkspaceQuota person={person} />}
            disabled={full}
            open={way === 'create'}
            onToggle={() => toggle('create')}
          >
            <CreateWorkspace onOpen={onOpen} />
          </WayCard>
        )}
        <WayCard
          icon={<IconMailShare />}
          title={t('claim-title')}
          open={way === 'claim'}
          onToggle={() => toggle('claim')}
        >
          <ClaimWorkspaces
            onDone={() => {
              setWay(null);
              refresh();
              onAdded?.();
            }}
          />
        </WayCard>
      </ul>
    </div>
  );
};
