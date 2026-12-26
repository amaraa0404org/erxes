import { IconBell, IconChecks, IconSettings } from '@tabler/icons-react';
import {
  AppBreadcrumb,
  Button,
  buttonVariants,
  PageContainer,
  PageHeader,
  PageSubHeader,
  ScrollArea,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { PersonalPageLink } from '~/modules/personal/personalLinks';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import type { Show } from './feed';
import { InboxContents } from './InboxContents';
import { ShowTabs, SourceSelect, WorkspaceStrip } from './InboxControls';
import { InboxNav } from './InboxNav';
import { PluginIcons } from './pluginIcons';
import { useScope } from './scope';
import { useNotificationActions, useUnread } from './useInbox';
import { useInboxAddress } from './useInboxAddress';

/** The page's name, the way to the settings, and Mark all read for what is on it. */
const Header = ({ orgId, unread }: { orgId?: string; unread: number }) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { page, scope } = useInboxAddress();
  const { read } = useNotificationActions();
  const personal = useWorkspaces()?.personal === true;
  const markAll = t('mark-all-read', 'Mark all read');
  const settings = t('settings-link', 'Settings');

  return (
    <PageHeader>
      <PageHeader.Start>
        <AppBreadcrumb items={[{ label: t('title', 'Notifications'), to: page, icon: IconBell }]} />
      </PageHeader.Start>
      <PageHeader.End>
        <PersonalPageLink
          to={personal ? paths.personal.preferences : paths.settings.notifications}
          aria-label={settings}
          className={buttonVariants({ variant: 'ghost' })}
        >
          <IconSettings />
          <span className="hidden sm:inline">{settings}</span>
        </PersonalPageLink>
        <Button
          variant="outline"
          aria-label={markAll}
          disabled={!unread || read.isPending}
          onClick={() => read.mutate({ organizationId: orgId, source: scope.source, read: true })}
        >
          <IconChecks />
          <span className="hidden sm:inline">{markAll}</span>
        </Button>
      </PageHeader.End>
    </PageHeader>
  );
};

/**
 * The person's notifications on a page of their own: in a workspace (`/notifications`, that
 * workspace picked) and on Profile (`/profile/notifications`, all of them).
 */
export const NotificationsPage = () => {
  const navigate = useNavigate();
  const [show, setShow] = useState<Show>('all');
  const { scope, hrefOf } = useInboxAddress();
  const { workspaces, picked, unread, waiting } = useScope(scope);
  const { total } = useUnread();

  return (
    <PluginIcons>
      <PageContainer>
        <Header orgId={picked?.orgId} unread={unread} />
        <div className="flex min-h-0 flex-1">
          <InboxNav workspaces={workspaces} picked={picked} source={scope.source} total={total} />
          <div className="flex min-w-0 flex-1 flex-col">
            {workspaces.length > 1 && (
              <div className="border-b md:hidden">
                <WorkspaceStrip
                  workspaces={workspaces}
                  picked={picked?.orgId}
                  onPick={(workspace) => void navigate(hrefOf({ workspace }))}
                />
              </div>
            )}
            <PageSubHeader variant="flush" className="items-center">
              <ShowTabs show={show} unread={scope.source ? 0 : waiting} onChange={setShow} />
              {picked && (
                <div className="ml-auto md:hidden">
                  <SourceSelect
                    orgId={picked.orgId}
                    source={scope.source}
                    onChange={(source) =>
                      void navigate(hrefOf({ workspace: picked.orgId, source }))
                    }
                  />
                </div>
              )}
            </PageSubHeader>
            <ScrollArea fitWidth className="flex-1">
              <div className="isolate mx-auto w-full max-w-3xl px-1 pt-3 pb-8 sm:px-4">
                <InboxContents
                  scope={scope}
                  show={show}
                  onPick={(workspace) => void navigate(hrefOf({ workspace }))}
                />
              </div>
            </ScrollArea>
          </div>
        </div>
      </PageContainer>
    </PluginIcons>
  );
};
