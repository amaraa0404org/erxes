import { IconChevronRight, IconSearch } from '@tabler/icons-react';
import { Badge, cn, InputGroup } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WorkspaceBadge } from './WorkspaceBadge';
import { lastWorkspaceState, type Workspace, workspaceHref } from './workspaces';

/** More than this many workspaces get a search box. */
const SEARCH_FROM = 6;

const matches = ({ name, role }: Workspace, query: string) => {
  const needle = query.trim().toLocaleLowerCase();

  return [name, role].some((text) => text.toLocaleLowerCase().includes(needle));
};

/** What a row says at its end: where the person is, was last, or how that workspace signs in. */
const RowNote = ({
  workspace,
  current,
  last,
  unread,
}: {
  workspace: Workspace;
  current: boolean;
  last: boolean;
  unread: number;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  if (unread > 0) {
    return (
      <Badge size="sm" aria-label={t('unread', { count: unread })}>
        {unread > 99 ? '99+' : unread}
      </Badge>
    );
  }

  const words =
    (current && t('current')) ||
    (last && t('last-used')) ||
    (workspace.signIn && t('signs-in-with', { label: workspace.signIn.label }));

  return words ? (
    <Badge variant="muted" size="sm">
      {words}
    </Badge>
  ) : null;
};

/**
 * The person's workspaces, a link each so one also opens in a new tab: the last one used first,
 * with a search box once there are many. `path` is the page to open there.
 */
export const WorkspaceList = ({
  organizations,
  currentId,
  unread = {},
  path,
}: {
  organizations: Workspace[];
  /** The workspace this page is in. */
  currentId?: string;
  /** Unread notifications by workspace. */
  unread?: Record<string, number>;
  path?: string;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const last = useAtomValue(lastWorkspaceState);
  const [query, setQuery] = useState('');

  const shown = organizations
    .toSorted((a, b) => Number(b.orgId === last) - Number(a.orgId === last))
    .filter((workspace) => matches(workspace, query));

  return (
    <div className="grid gap-3">
      {organizations.length > SEARCH_FROM && (
        <InputGroup>
          <InputGroup.Addon>
            <IconSearch />
          </InputGroup.Addon>
          <InputGroup.Input
            type="search"
            value={query}
            aria-label={t('find')}
            placeholder={t('find')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </InputGroup>
      )}
      <ul aria-label={t('yours')} className="divide-y overflow-hidden rounded-lg border">
        {shown.map((workspace) => {
          const current = workspace.orgId === currentId;

          return (
            <li key={workspace.orgId}>
              <a
                href={workspaceHref(workspace, path)}
                aria-current={current ? 'true' : undefined}
                className={cn(
                  'group flex items-center gap-3 p-3 text-sm outline-none hover:bg-accent focus-visible:bg-accent',
                  current && 'bg-primary/5',
                )}
              >
                <WorkspaceBadge name={workspace.name} logoUrl={workspace.logoUrl} size="xl" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{workspace.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{workspace.role}</span>
                </span>
                <RowNote
                  workspace={workspace}
                  current={current}
                  last={workspace.orgId === last}
                  unread={unread[workspace.orgId] ?? 0}
                />
                <IconChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                />
              </a>
            </li>
          );
        })}
        {!shown.length && (
          <li className="p-4 text-center text-sm text-muted-foreground">{t('no-match')}</li>
        )}
      </ul>
    </div>
  );
};
