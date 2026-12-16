import { paths } from '~/lib/paths';
import { IconChevronRight, IconSearch } from '@tabler/icons-react';
import { Badge, Button, InputGroup } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSignOut } from '~/modules/auth/session';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { WorkspaceBadge } from './WorkspaceBadge';
import {
  lastWorkspaceState,
  type Workspace,
  type Workspaces,
  workspaceAddress,
} from './workspaces';

/** More than this many organisations get a search box. */
const SEARCH_FROM = 6;

const matches = (workspace: Workspace, query: string) => {
  const needle = query.trim().toLowerCase();

  return (
    !needle ||
    workspace.name.toLowerCase().includes(needle) ||
    workspace.role.toLowerCase().startsWith(needle)
  );
};

/** The last one picked first, then the home organisation, then the rest as core lists them. */
const ordered = (workspaces: Workspaces, last: string | null) =>
  workspaces.organizations.toSorted((a, b) => Number(b.orgId === last) - Number(a.orgId === last));

/**
 * Signed in to several organisations on an unscoped page: pick one. Each row is a link, so it
 * also opens in a new tab. `path` is the page the member was going to; it opens there.
 */
export const WorkspaceChooser = ({
  workspaces,
  path,
  notice,
}: {
  workspaces: Workspaces;
  path?: string;
  /** Why the chooser shows instead of the page asked for. */
  notice?: string;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const last = useAtomValue(lastWorkspaceState);
  const signOut = useSignOut();
  const [query, setQuery] = useState('');
  const shown = ordered(workspaces, last).filter((workspace) => matches(workspace, query));

  return (
    <AuthShell
      title={t('choose-title', 'Choose a workspace')}
      subtitle={t('choose-subtitle', 'You can switch any time from the top bar.')}
    >
      <div className="flex flex-col gap-4">
        {notice && (
          <output className="block text-center text-sm text-muted-foreground">{notice}</output>
        )}
        {workspaces.organizations.length > SEARCH_FROM && (
          <InputGroup>
            <InputGroup.Addon>
              <IconSearch />
            </InputGroup.Addon>
            <InputGroup.Input
              type="search"
              value={query}
              aria-label={t('find', 'Find a workspace')}
              placeholder={t('find', 'Find a workspace')}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
        )}
        <ul aria-label={t('yours', 'Your workspaces')} className="divide-y rounded-lg border">
          {shown.map((workspace) => (
            <li key={workspace.orgId}>
              <a
                href={workspaceAddress(workspace.orgId, path)}
                className="flex items-center gap-3 p-3 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-hidden"
              >
                <WorkspaceBadge name={workspace.name} size="xl" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{workspace.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{workspace.role}</span>
                </span>
                {workspace.orgId === last && (
                  <Badge variant="muted" size="sm">
                    {t('last-used', 'Last used')}
                  </Badge>
                )}

                <IconChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </a>
            </li>
          ))}
          {!shown.length && (
            <li className="p-4 text-center text-sm text-muted-foreground">
              {t('no-match', 'No workspace matches. Ask an admin there to invite you.')}
            </li>
          )}
        </ul>
        <a
          className="text-center text-sm font-medium text-primary-text hover:underline"
          href={paths.personal.root}
        >
          {t('open-profile', 'Open my profile')}
        </a>
        <Button variant="ghost" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          {t('sign-out', 'Sign out')}
        </Button>
      </div>
    </AuthShell>
  );
};
