import type { PersonalIdentity } from '@erxes/core-contract';
import { IconChevronRight, IconMailShare, IconPlus } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClaimWorkspaces } from './ClaimWorkspaces';
import { CreateWorkspace } from './CreateWorkspace';
import { LockedWorkspaces } from './LockedWorkspaces';
import { useRefreshWorkspaces } from './useRefreshWorkspaces';
import { WorkspaceInvitations } from './WorkspaceInvitations';

type Way = 'create' | 'claim';

/** One way to add a workspace: a row that opens its form in place. */
const WayCard = ({
  icon,
  title,
  help,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  title: string;
  help: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) => (
  <li>
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex w-full cursor-pointer items-center gap-3 p-4 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-text [&_svg]:size-4"
      >
        {icon}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">{help}</span>
      </span>
      <IconChevronRight
        aria-hidden
        className={cn(
          'size-4 shrink-0 text-muted-foreground transition-transform',
          open && 'rotate-90',
        )}
      />
    </button>
    {open && <div className="border-t p-4">{children}</div>}
  </li>
);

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
  const [way, setWay] = useState<Way | null>(first && person.canCreate ? 'create' : null);
  const toggle = (next: Way) => setWay(way === next ? null : next);

  return (
    <div className="grid gap-5">
      <WorkspaceInvitations onOpen={onOpen} />
      {person.locked.length > 0 && (
        <LockedWorkspaces workspaces={person.locked} onUnlocked={onOpen} />
      )}
      <ul className="divide-y overflow-hidden rounded-lg border">
        {person.canCreate && (
          <WayCard
            icon={<IconPlus />}
            title={t('create-title')}
            help={t('create-help')}
            open={way === 'create'}
            onToggle={() => toggle('create')}
          >
            <CreateWorkspace onOpen={onOpen} />
          </WayCard>
        )}
        <WayCard
          icon={<IconMailShare />}
          title={t('claim-title')}
          help={t('claim-help')}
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
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t('ask-admin', { email: person.email })}
      </p>
    </div>
  );
};
