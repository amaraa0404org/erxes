import type { SearchHit } from '@erxes/core-contract';
import { type PluginSearchHit, SearchType } from '@erxes/core-contract/values';
import { IconPuzzle } from '@tabler/icons-react';
import { Command, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { AskAssistantGroup } from '~/modules/assistant/AskAssistantGroup';
import { useFavorites, useWorkspaceFavorites } from '~/modules/favorites/useFavorites';
import type { NavApp } from '~/modules/navigation/apps';
import { useSidePanel } from '~/modules/side-panel/useSidePanel';
import {
  ALL_WORKSPACES,
  targetsInScope,
  type WorkspaceScope,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { PersonalPagesGroup } from './PersonalPagesGroup';
import { CORE_TYPES, GroupFailed, HitItem } from './searchHits';
import { useGlobalSearch, useWorkspaceSearch } from './useGlobalSearch';
import { FavoriteGroup, WorkspaceGroups } from './WorkspaceSearchGroups';

export interface SearchBodyProps {
  text: string;
  apps: NavApp[];
  appLabel: (app: NavApp) => string;
  /** The page an app opens at. */
  pageOf: (app: NavApp) => string;
  onOpenApp: (app: NavApp) => void;
  onDone: () => void;
  /** The organisations search reaches, this tab's first; null for this tab's alone. */
  targets?: WorkspaceTarget[] | null;
  /** Every organisation in `targets`, or one. */
  scope?: WorkspaceScope;
}

/** Core's matches, one group per type, each opening in the side panel. */
const CoreGroups = ({ hits, onDone }: { hits: SearchHit[]; onDone: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const navigate = useNavigate();
  const { openRecord } = useSidePanel();

  const open = (hit: SearchHit) => {
    const { contentType } = CORE_TYPES[hit.type];

    if (contentType) openRecord({ contentType, contentId: hit.id });
    else void navigate(paths.settings.structure);

    onDone();
  };

  return SearchType.options.map((type) => {
    const group = hits.filter((hit) => hit.type === type);
    const meta = CORE_TYPES[type];

    return group.length ? (
      <Command.Group key={type} heading={t(`types.${type}`, meta.label)}>
        {group.map((hit) => (
          <HitItem
            key={hit.id}
            value={`${type}:${hit.id}`}
            icon={meta.icon}
            title={hit.title}
            subtitle={hit.subtitle}
            onSelect={() => open(hit)}
          />
        ))}
      </Command.Group>
    ) : null;
  });
};

/** One plugin source's matches, or why it failed; it opens a hit in the panel or at its path. */
const PluginGroup = ({
  source,
  onDone,
}: {
  source: ReturnType<typeof useGlobalSearch>['plugins'][number];
  onDone: () => void;
}) => {
  const navigate = useNavigate();
  const { openRecord } = useSidePanel();
  const { plugin, label, path, query } = source;

  const open = (hit: PluginSearchHit) => {
    if (hit.recordType) openRecord({ contentType: hit.recordType, contentId: hit.id });
    else if (hit.path) void navigate(hit.path);

    onDone();
  };

  if (!query.error && !query.data?.data.length) return null;

  return (
    <Command.Group heading={label}>
      {query.error && <GroupFailed error={query.error} />}
      {query.data?.data.map((hit) => (
        <HitItem
          key={hit.id}
          value={`${plugin}${path}:${hit.id}`}
          icon={IconPuzzle}
          title={hit.title}
          subtitle={hit.subtitle}
          leadsTo={hit.recordType ? undefined : (hit.path ?? undefined)}
          onSelect={() => open(hit)}
        />
      ))}
    </Command.Group>
  );
};

/**
 * What search reaches: this tab's organisation (apps, plugins and the assistant answer only
 * here) and the other organisations in scope, with the favorites of all of them.
 */
const useSearchReach = (targets: WorkspaceTarget[] | null, scope: WorkspaceScope) => {
  const inScope = targets ? targetsInScope(targets, scope) : null;
  const here = inScope ? inScope.some(({ current }) => current) : true;
  const own = useFavorites().favorites;
  const everywhere = useWorkspaceFavorites(inScope);

  return {
    here,
    others: inScope?.filter(({ current }) => !current) ?? [],
    favorites: inScope ? everywhere : own.map((favorite) => ({ favorite, target: undefined })),
  };
};

/**
 * The search box's results: favorites and apps by name, then core's groups, then each
 * plugin's, then each other organisation's. Loaded when the box first opens, since the top
 * bar is in every page's shell.
 */
export const SearchResults = ({
  text,
  apps,
  appLabel,
  pageOf,
  onOpenApp,
  onDone,
  targets = null,
  scope = ALL_WORKSPACES,
}: SearchBodyProps) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const reach = useSearchReach(targets, scope);
  const { q, typing, core, plugins } = useGlobalSearch(text, reach.here);
  const elsewhere = useWorkspaceSearch(q, reach.others);
  const needle = text.trim().toLowerCase();
  // With linked organisations the person's own pages are a search away too.
  const personal = useWorkspaces()?.personal === true;

  const matchingApps = reach.here
    ? apps.filter((app) => appLabel(app).toLowerCase().includes(needle))
    : [];

  const matchingFavorites = reach.favorites.filter(({ favorite }) =>
    favorite.label.toLowerCase().includes(needle),
  );

  const hits = reach.here ? (core.data?.data ?? []) : [];
  const ownPlugins = reach.here ? plugins : [];
  const queries = [...ownPlugins, ...elsewhere].map(({ query }) => query);
  const loading = typing || (reach.here && core.isFetching) || queries.some((x) => x.isFetching);
  const found = hits.length + queries.reduce((sum, x) => sum + (x.data?.data.length ?? 0), 0);

  return (
    <Command.List>
      <FavoriteGroup favorites={matchingFavorites} onDone={onDone} />
      {matchingApps.length > 0 && (
        <Command.Group heading={t('apps', 'Apps')}>
          {matchingApps.map((app) => (
            <HitItem
              key={app.id}
              value={`app:${app.id}`}
              icon={app.icon}
              title={appLabel(app)}
              leadsTo={pageOf(app)}
              onSelect={() => {
                onOpenApp(app);
                onDone();
              }}
            />
          ))}
        </Command.Group>
      )}
      {personal && <PersonalPagesGroup needle={needle} onDone={onDone} />}
      {reach.here && core.error && <GroupFailed error={core.error} />}
      <CoreGroups hits={hits} onDone={onDone} />
      {ownPlugins.map((source) => (
        <PluginGroup key={`${source.plugin}${source.path}`} source={source} onDone={onDone} />
      ))}
      <WorkspaceGroups results={elsewhere} onDone={onDone} />
      {reach.here && <AskAssistantGroup text={text} onDone={onDone} />}
      {loading && <Spinner size="sm" className="my-3" />}
      {!loading && q && found + matchingApps.length + matchingFavorites.length === 0 && (
        <Command.Empty>{t('none', 'Nothing matches “{{q}}”', { q })}</Command.Empty>
      )}
      {!q && !matchingApps.length && (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          {t('hint', 'Type at least 2 characters')}
        </p>
      )}
    </Command.List>
  );
};
