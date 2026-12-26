import type { SearchHit } from '@erxes/core-contract';
import { IconStar } from '@tabler/icons-react';
import { Command } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { WorkspaceFavorite } from '~/modules/favorites/useFavorites';
import { openInTarget, type WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';
import { WorkspaceTag } from '~/modules/workspaces/crossWorkspaceScope';
import { CORE_TYPES, GroupFailed, HitItem } from './searchHits';
import type { useWorkspaceSearch } from './useGlobalSearch';

/** The favorites whose name has the text, each opening in its organisation and named by it. */
export const FavoriteGroup = ({
  favorites,
  onDone,
}: {
  /** `target` is set when the list spans organisations. */
  favorites: { favorite: WorkspaceFavorite['favorite']; target?: WorkspaceTarget }[];
  onDone: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'favorites' });
  const navigate = useNavigate();
  const go = (path: string) => void navigate(path);

  return favorites.length ? (
    <Command.Group heading={t('title', 'Favorites')}>
      {favorites.map(({ favorite, target }) => (
        <HitItem
          key={`${target?.orgId ?? ''}:${favorite.id}`}
          value={`favorite:${target?.orgId ?? ''}:${favorite.id}`}
          icon={IconStar}
          title={favorite.label}
          subtitle={target && <WorkspaceTag name={target.name} />}
          leadsTo={!target || target.current ? favorite.path : undefined}
          onSelect={() => {
            if (target) openInTarget(target, favorite.path, go);
            else go(favorite.path);
            onDone();
          }}
        />
      ))}
    </Command.Group>
  ) : null;
};

/**
 * Another organisation's core matches, under its name. A hit opens its page there: records
 * and pages of another organisation never open in this tab's.
 */
const WorkspaceGroup = ({
  target,
  query,
  onDone,
}: ReturnType<typeof useWorkspaceSearch>[number] & { onDone: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const navigate = useNavigate();
  const hits = query.data?.data ?? [];

  const open = (hit: SearchHit) => {
    openInTarget(target, CORE_TYPES[hit.type].path(hit.id), (path) => void navigate(path));
    onDone();
  };

  if (!query.error && !hits.length) return null;

  return (
    <Command.Group heading={target.name}>
      {query.error && <GroupFailed error={query.error} />}
      {hits.map((hit) => (
        <HitItem
          key={`${hit.type}:${hit.id}`}
          value={`${target.orgId}:${hit.type}:${hit.id}`}
          icon={CORE_TYPES[hit.type].icon}
          title={hit.title}
          subtitle={
            <>
              {hit.subtitle && <span className="truncate">{hit.subtitle}</span>}
              <span>{t(`types.${hit.type}`, CORE_TYPES[hit.type].label)}</span>
              <WorkspaceTag name={target.name} />
            </>
          }
          onSelect={() => open(hit)}
        />
      ))}
    </Command.Group>
  );
};

/** Every other organisation's group, in the session's order. */
export const WorkspaceGroups = ({
  results,
  onDone,
}: {
  results: ReturnType<typeof useWorkspaceSearch>;
  onDone: () => void;
}) =>
  results.map((result) => <WorkspaceGroup key={result.target.orgId} {...result} onDone={onDone} />);
