import { QueryState } from '~/components/QueryState';
import type { Show } from './feed';
import { Invitations } from './Invitations';
import { InboxEmpty, WorkspaceNotifications } from './NotificationList';
import { type Scope, within } from './scope';
import { useInbox } from './useInbox';
import { WorkspaceGroup } from './WorkspaceGroup';

/**
 * The list itself, the same in the bell's panel (`compact`) and on the page: the invitations,
 * then each workspace's notifications in a group, or every one of the workspace picked.
 */
export const InboxContents = ({
  scope,
  show,
  compact,
  onPick,
  onOpen,
}: {
  scope: Scope;
  show: Show;
  compact?: boolean;
  onPick: (workspace: string) => void;
  onOpen?: () => void;
}) => (
  <QueryState query={useInbox(show)}>
    {(inbox) => {
      const { picked, invitations } = within(inbox, scope);
      const groups = inbox.workspaces.filter(({ notifications }) => notifications.length);
      const hasNothing = picked ? !picked.notifications.length && !scope.source : !groups.length;

      return (
        <>
          <Invitations waiting={invitations} onOpen={onOpen} />
          {hasNothing ? (
            !invitations.length && <InboxEmpty show={show} />
          ) : picked ? (
            <div className={compact ? 'px-1' : undefined}>
              <WorkspaceNotifications
                key={`${picked.orgId}/${scope.source ?? ''}/${show}`}
                workspace={picked}
                source={scope.source}
                show={show}
                compact={compact}
                onOpen={onOpen}
              />
            </div>
          ) : (
            groups.map((workspace) => (
              <WorkspaceGroup
                key={`${workspace.orgId}/${show}`}
                workspace={workspace}
                show={show}
                compact={compact}
                onPick={() => onPick(workspace.orgId)}
                onOpen={onOpen}
              />
            ))
          )}
        </>
      );
    }}
  </QueryState>
);
