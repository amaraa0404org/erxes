import { IconPlus } from '@tabler/icons-react';
import { Button, Sheet } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useWorkspaceUnreadCounts } from '~/modules/notifications/workspaceNotifications';
import { AddWorkspaceDialog } from './AddWorkspaceDialog';
import { useWorkspaceTargets } from './useWorkspaceTargets';
import { WorkspaceList } from './WorkspaceList';
import { switchTarget, type WorkspaceState } from './workspaces';

/** The workspace rail's content on a narrow screen, where the rail itself has no room. */
export const WorkspacesSheet = ({
  state,
  onClose,
}: {
  state: WorkspaceState;
  onClose: () => void;
}) => {
  const { t } = useTranslation('workspace');
  const { pathname } = useLocation();
  const { byOrg } = useWorkspaceUnreadCounts(useWorkspaceTargets());
  const [adding, setAdding] = useState(false);

  if (adding) return <AddWorkspaceDialog open onOpenChange={onClose} />;

  return (
    <Sheet open onOpenChange={onClose}>
      <Sheet.View side="left" className="w-80 max-w-full">
        <Sheet.Header>
          <Sheet.Title>{t('workspaces.yours')}</Sheet.Title>
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content>
          <div className="grid gap-3">
            <WorkspaceList
              organizations={state.organizations}
              currentId={state.current?.orgId}
              unread={byOrg}
              path={switchTarget(pathname)}
            />
            <Button variant="outline" onClick={() => setAdding(true)}>
              <IconPlus />
              {t('add.title')}
            </Button>
          </div>
        </Sheet.Content>
      </Sheet.View>
    </Sheet>
  );
};
