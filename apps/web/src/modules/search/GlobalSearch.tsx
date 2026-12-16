import { IconSearch } from '@tabler/icons-react';
import { Button, Command, Spinner, usePageHotkey } from 'erxes-ui';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { ALL_WORKSPACES, type WorkspaceScope } from '~/modules/workspaces/crossWorkspace';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { WorkspaceScopePicker } from '~/modules/workspaces/crossWorkspaceScope';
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
  onOpenApp,
}: Omit<SearchBodyProps, 'text' | 'onDone' | 'targets' | 'scope'>) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [scope, setScope] = useState<WorkspaceScope>(ALL_WORKSPACES);
  const targets = useWorkspaceTargets();
  const label = t('title', 'Search');

  usePageHotkey('mod+k', () => setOpen(true));

  const close = () => {
    setOpen(false);
    setText('');
  };

  return (
    <>
      <CoreTabTooltip label={`${label} (Ctrl/⌘ K)`}>
        <Button
          type="button"
          size="icon"
          variant="nav"
          aria-label={label}
          aria-keyshortcuts="Control+K Meta+K"
          className="relative shrink-0"
          onClick={() => setOpen(true)}
        >
          <IconSearch className="size-4" />
        </Button>
      </CoreTabTooltip>
      <Command.Dialog
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
        title={label}
        description={t('description', 'Search records and apps')}
        shouldFilter={false}
        className="max-w-2xl"
      >
        <Command.Input
          value={text}
          onValueChange={setText}
          placeholder={t('placeholder', 'Search people, companies, products and more')}
        />
        {targets && (
          <div className="flex justify-end border-b px-2 py-1">
            <WorkspaceScopePicker targets={targets} value={scope} onChange={setScope} />
          </div>
        )}
        <Suspense fallback={<Spinner size="sm" className="my-3" />}>
          <SearchResults
            text={text}
            apps={apps}
            appLabel={appLabel}
            onOpenApp={onOpenApp}
            onDone={close}
            targets={targets}
            scope={scope}
          />
        </Suspense>
      </Command.Dialog>
    </>
  );
};
