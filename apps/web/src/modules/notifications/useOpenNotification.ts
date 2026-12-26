import type { PersonalNotification } from '@erxes/core-contract';
import { useNavigate } from 'react-router-dom';
import { openWorkspace, useWorkspaces } from '~/modules/workspaces/workspaces';
import { useNotificationActions } from './useInbox';

/**
 * Whether a notification is of the workspace this page is in: what it opens and names is
 * reachable without leaving the page.
 */
export const useIsHere = () => {
  const state = useWorkspaces();

  return ({ orgId }: PersonalNotification) => !state?.personal || state.current?.orgId === orgId;
};

/** Opens what a notification is about, in the workspace it is from, and marks it read. */
export const useOpenNotification = (onOpen?: () => void) => {
  const navigate = useNavigate();
  const isHere = useIsHere();
  const { read } = useNotificationActions();

  return (notification: PersonalNotification) => {
    const { id, orgId, link, readAt } = notification;
    const change = { organizationId: orgId, ids: [id], read: true };

    if (!link || isHere(notification)) {
      if (!readAt) read.mutate(change);

      if (link) void navigate(link);
    } else {
      const go = () => openWorkspace(orgId, link);

      // The other workspace's page loads in place of this one, which would cut the read short.
      if (readAt) go();
      else void read.mutateAsync(change).then(go, go);
    }

    if (link) onOpen?.();
  };
};
