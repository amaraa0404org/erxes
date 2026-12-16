import { IconSearch } from '@tabler/icons-react';
import { Button, Command, Spinner, usePageHotkey } from 'erxes-ui';
import { type ReactNode, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import {
  ALL_WORKSPACES,
  type WorkspaceScope,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';
import { WorkspaceScopePicker } from '~/modules/workspaces/crossWorkspaceScope';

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
        {targets && targets.length > 1 && (
          <div className="flex justify-end border-b px-2 py-1">
            <WorkspaceScopePicker targets={targets} value={scope} onChange={setScope} />
          </div>
        )}
        <Suspense fallback={<Spinner size="sm" className="my-3" />}>
          {children({ text, scope, close })}
        </Suspense>
      </Command.Dialog>
    </>
  );
};
