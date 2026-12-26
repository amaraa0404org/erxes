import { lazyNamed } from 'erxes-ui';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { SearchDialog } from './SearchDialog';
import type { SearchBodyProps } from './SearchResults';

const SearchResults = lazyNamed(() => import('./SearchResults'), 'SearchResults');

/**
 * The top bar's search: favorites, apps, people, companies, products, team members,
 * units and every plugin's records in one box. Opens with its button or Ctrl/⌘ K. With linked
 * organisations it searches all of them, or the one picked, and names each result's.
 */
export const GlobalSearch = ({
  apps,
  appLabel,
  pageOf,
  onOpenApp,
}: Omit<SearchBodyProps, 'text' | 'onDone' | 'targets' | 'scope'>) => {
  const targets = useWorkspaceTargets();

  return (
    <SearchDialog targets={targets}>
      {({ text, scope, close }) => (
        <SearchResults
          text={text}
          apps={apps}
          appLabel={appLabel}
          pageOf={pageOf}
          onOpenApp={onOpenApp}
          onDone={close}
          targets={targets}
          scope={scope}
        />
      )}
    </SearchDialog>
  );
};
