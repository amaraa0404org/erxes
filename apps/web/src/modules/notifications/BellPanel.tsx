import { IconArrowsDiagonal, IconChecks, IconSettings } from '@tabler/icons-react';
import { Button, buttonVariants, IconTip, ScrollArea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { PersonalPageLink } from '~/modules/personal/personalLinks';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import type { Show } from './feed';
import { InboxContents } from './InboxContents';
import { ShowTabs, SourceSelect, WorkspaceStrip } from './InboxControls';
import { PluginIcons } from './pluginIcons';
import { type Scope, useScope } from './scope';
import { useInboxAddress } from './useInboxAddress';
import { useNotificationActions } from './useInbox';

/** Mark read what the panel shows, the settings, and the full page of the same. */
const PanelActions = ({
  scope,
  unread,
  onLeave,
}: {
  scope: Scope;
  unread: number;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { read } = useNotificationActions();
  const { hrefOf } = useInboxAddress();
  const personal = useWorkspaces()?.personal === true;
  const markAll = t('mark-all-read', 'Mark all read');
  const settings = t('settings-link', 'Settings');
  const openInbox = t('open-inbox', 'Open inbox');
  const link = buttonVariants({ variant: 'ghost', tone: 'muted', size: 'icon' });

  return (
    <div className="flex items-center gap-0.5">
      <IconTip label={markAll}>
        <Button
          variant="ghost"
          tone="muted"
          size="icon"
          aria-label={markAll}
          disabled={!unread}
          onClick={() =>
            read.mutate({ organizationId: scope.workspace, source: scope.source, read: true })
          }
        >
          <IconChecks />
        </Button>
      </IconTip>
      <IconTip label={settings}>
        <PersonalPageLink
          to={personal ? paths.personal.preferences : paths.settings.notifications}
          aria-label={settings}
          onClick={onLeave}
          className={link}
        >
          <IconSettings />
        </PersonalPageLink>
      </IconTip>
      <IconTip label={openInbox}>
        <PersonalPageLink
          to={hrefOf(scope)}
          aria-label={openInbox}
          onClick={onLeave}
          className={link}
        >
          <IconArrowsDiagonal />
        </PersonalPageLink>
      </IconTip>
    </div>
  );
};

/** The bell's panel: the person's newest notifications, by workspace, or of the one picked. */
export const BellPanel = ({ onLeave }: { onLeave: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const [show, setShow] = useState<Show>('all');
  const [scope, setScope] = useState<Scope>({});
  const { workspaces, picked, unread, waiting } = useScope(scope);

  return (
    <PluginIcons>
      <div className="flex max-h-(--available-height) flex-col">
        <div className="flex items-center justify-between gap-2 py-1.5 pr-2 pl-3">
          <h2 className="text-base font-semibold">{t('title', 'Notifications')}</h2>
          <PanelActions
            scope={{ workspace: picked?.orgId, source: scope.source }}
            unread={unread}
            onLeave={onLeave}
          />
        </div>
        {workspaces.length > 1 && (
          <WorkspaceStrip
            workspaces={workspaces}
            picked={picked?.orgId}
            onPick={(workspace) => setScope({ workspace })}
          />
        )}
        <div className="flex items-center justify-between gap-2 border-b pr-2 pl-1">
          <ShowTabs show={show} unread={scope.source ? 0 : waiting} onChange={setShow} />
          {picked && (
            <SourceSelect
              orgId={picked.orgId}
              source={scope.source}
              onChange={(source) => setScope({ workspace: picked.orgId, source })}
            />
          )}
        </div>
        <ScrollArea fitWidth className="min-h-0 flex-1 sm:max-h-128">
          {/* Its own layer, so the groups' names stay under the scrollbar. */}
          <div className="isolate pt-2 pb-1">
            <InboxContents
              scope={scope}
              show={show}
              compact
              onPick={(workspace) => setScope({ workspace })}
              onOpen={onLeave}
            />
          </div>
        </ScrollArea>
      </div>
    </PluginIcons>
  );
};
