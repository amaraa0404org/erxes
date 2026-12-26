import { IconSearch } from '@tabler/icons-react';
import { Command, lazyNamed, LoadingBoundary, Spinner, usePageHotkey } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { modShortcut } from '~/lib/platform';
import { useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { barControl } from '~/modules/navigation/coreTabStyles';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import {
  ALL_WORKSPACES,
  type WorkspaceScope,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';

const WorkspaceScopePicker = lazyNamed(
  () =>
    import('~/modules/workspaces/crossWorkspaceScope').then(({ WorkspaceScopePicker: Picker }) => ({
      WorkspaceScopePicker: Picker,
    })),
  'WorkspaceScopePicker',
);

/**
 * From `lg` up, the bar's search is a field to click: the box's hint and its shortcut, frosted
 * on a frame's ground. Below, and in a rail, it stays an icon.
 */
const SEARCH_FIELD =
  'w-8 border border-transparent lg:w-44 lg:justify-start lg:gap-2 lg:border-border/75 lg:bg-background/75 lg:px-2.5 lg:text-muted-foreground lg:shadow-xs lg:hover:border-border lg:hover:bg-background lg:hover:text-foreground xl:w-52 lg:group-data-[framed=true]/layout:border-foreground/10 lg:group-data-[framed=true]/layout:bg-background/70 lg:group-data-[framed=true]/layout:backdrop-blur-sm';

/**
 * The bar's way into search, named "Search" and showing only that word, as a label must hold
 * what it shows. The shortcut chip sits over the field's end, outside the button: it is a
 * hint, read from `aria-keyshortcuts`, and clicks pass through it.
 */
const SearchTrigger = ({ label, onOpen }: { label: string; onOpen: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const vertical = useCoreTabVertical();

  return (
    <span className="relative flex shrink-0">
      <CoreTabTooltip label={`${label} (Ctrl/⌘ K)`}>
        <button
          type="button"
          aria-label={label}
          aria-keyshortcuts="Control+K Meta+K"
          className={barControl(vertical ? 'w-8' : SEARCH_FIELD)}
          onClick={onOpen}
        >
          <IconSearch className={vertical ? 'size-4' : 'size-4 lg:size-3.5'} />
          {!vertical && (
            <span aria-hidden className="hidden flex-1 text-left font-normal lg:inline">
              {t('placeholder-short', 'Search…')}
            </span>
          )}
        </button>
      </CoreTabTooltip>
      {!vertical && (
        <kbd
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-2 hidden h-5 -translate-y-1/2 items-center rounded-md border border-border/80 px-1.5 font-sans text-3xs font-medium text-muted-foreground lg:inline-flex"
        >
          {modShortcut('K')}
        </kbd>
      )}
    </span>
  );
};

/** What the box hands its results: the text, the organisations picked, and how to close. */
export interface SearchState {
  text: string;
  scope: WorkspaceScope;
  close: () => void;
}

/**
 * The top bar's search box: its button, Ctrl/⌘ K, the text and, across several organisations,
 * which of them. `children` draws the results, loaded when the box first opens.
 */
export const SearchDialog = ({
  targets,
  children,
}: {
  /** The organisations search reaches; null for this tab's alone. */
  targets: WorkspaceTarget[] | null;
  children: (state: SearchState) => ReactNode;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [scope, setScope] = useState<WorkspaceScope>(ALL_WORKSPACES);
  const label = t('title', 'Search');

  usePageHotkey('mod+k', () => setOpen(true));

  const close = () => {
    setOpen(false);
    setText('');
  };

  return (
    <>
      <SearchTrigger label={label} onOpen={() => setOpen(true)} />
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
        {open && targets && targets.length > 1 && (
          <div className="flex justify-end border-b px-2 py-1">
            <LoadingBoundary fallback={null}>
              <WorkspaceScopePicker targets={targets} value={scope} onChange={setScope} />
            </LoadingBoundary>
          </div>
        )}
        <LoadingBoundary fallback={<Spinner size="sm" className="my-3" />}>
          {children({ text, scope, close })}
        </LoadingBoundary>
      </Command.Dialog>
    </>
  );
};
