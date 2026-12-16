import { IconBuildingSkyscraper } from '@tabler/icons-react';
import { cn, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ALL_WORKSPACES, type WorkspaceScope, type WorkspaceTarget } from './crossWorkspace';
import { workspaceInitials, workspaceTone } from './workspaces';

/**
 * An organisation's initials in a small square, tinted as its badge is: the mark beside a
 * result, a tab or a notification from it.
 */
export const WorkspaceMark = ({ name, className }: { name: string; className?: string }) => (
  <span
    aria-hidden
    className={cn(
      'inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-3xs font-semibold',
      workspaceTone(name),
      className,
    )}
  >
    {workspaceInitials(name)}
  </span>
);

/** Which organisation a result is from: its mark and name, read out as “In <name>”. */
export const WorkspaceTag = ({ name, className }: { name: string; className?: string }) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground',
        className,
      )}
    >
      <WorkspaceMark name={name} />
      <span className="sr-only">{t('in', 'In {{name}}', { name })}</span>
      <span aria-hidden className="truncate">
        {name}
      </span>
    </span>
  );
};

const ScopeOption = ({ name, count }: { name?: string; count?: number }) => {
  const { t } = useTranslation('crossWorkspace');

  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      {name ? (
        <WorkspaceMark name={name} />
      ) : (
        <IconBuildingSkyscraper className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="truncate">{name ?? t('all', 'All workspaces')}</span>
      {Boolean(count) && (
        <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground tabular-nums">
          {count && count > 99 ? '99+' : count}
        </span>
      )}
    </span>
  );
};

/**
 * Every organisation or one: what search and the inbox show. Each option can carry a count
 * (the unread in each), which the trigger leaves out.
 */
export const WorkspaceScopePicker = ({
  targets,
  value,
  onChange,
  counts,
  className,
}: {
  targets: WorkspaceTarget[];
  value: WorkspaceScope;
  onChange: (scope: WorkspaceScope) => void;
  /** By organisation id; the total shows beside All workspaces. */
  counts?: Record<string, number>;
  className?: string;
}) => {
  const { t } = useTranslation('crossWorkspace');
  const picked = targets.find(({ orgId }) => orgId === value);
  const total = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : undefined;

  return (
    <Select value={picked ? picked.orgId : ALL_WORKSPACES} onValueChange={onChange}>
      <Select.Trigger aria-label={t('scope', 'Workspace')} className={cn('w-auto', className)}>
        <Select.Value>
          <ScopeOption name={picked?.name} />
        </Select.Value>
      </Select.Trigger>
      <Select.Content align="end" className="min-w-52">
        <Select.Item value={ALL_WORKSPACES}>
          <ScopeOption count={total} />
        </Select.Item>
        <Select.Separator />
        {targets.map((target) => (
          <Select.Item key={target.orgId} value={target.orgId}>
            <ScopeOption name={target.name} count={counts?.[target.orgId]} />
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
