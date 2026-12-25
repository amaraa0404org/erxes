import { Command, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useWorkspaceFavorites } from '~/modules/favorites/useFavorites';
import {
  targetsInScope,
  type WorkspaceScope,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';
import { PersonalPagesGroup } from './PersonalPagesGroup';
import { useSearchText, useWorkspaceSearch } from './useGlobalSearch';
import { FavoriteGroup, WorkspaceGroups } from './WorkspaceSearchGroups';

/**
 * Search on Profile, outside every organisation: the person's own pages, then each
 * organisation's favorites and records in its own group. A hit opens in its organisation.
 */
export const PersonalSearchResults = ({
  text,
  targets,
  scope,
  onDone,
}: {
  text: string;
  targets: WorkspaceTarget[];
  scope: WorkspaceScope;
  onDone: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const inScope = targetsInScope(targets, scope);
  const { q, typing } = useSearchText(text);
  const results = useWorkspaceSearch(q, inScope);
  const needle = text.trim().toLowerCase();

  const favorites = useWorkspaceFavorites(inScope).filter(({ favorite }) =>
    favorite.label.toLowerCase().includes(needle),
  );

  const loading = typing || results.some(({ query }) => query.isFetching);
  const found = results.reduce((sum, { query }) => sum + (query.data?.data.length ?? 0), 0);

  return (
    <Command.List>
      <PersonalPagesGroup needle={needle} onDone={onDone} />
      <FavoriteGroup favorites={favorites} onDone={onDone} />
      <WorkspaceGroups results={results} onDone={onDone} />
      {loading && <Spinner size="sm" className="my-3" />}
      {!loading && q && found + favorites.length === 0 && (
        <Command.Empty>{t('none', 'Nothing matches “{{q}}”', { q })}</Command.Empty>
      )}
    </Command.List>
  );
};
