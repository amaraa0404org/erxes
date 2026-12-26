import { useEffect, useEffectEvent, useRef } from 'react';
import { usePersonUpdates } from '~/lib/live';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { type Arrival, arrivalsSince, type Known } from './arrivals';
import { useDesktopPopups } from './useDesktopPopups';
import { unreadAgain, useInbox } from './useInbox';
import { useNotificationToasts } from './useNotificationToasts';

/**
 * Keeps the person's notifications live and tells them what comes, from every workspace and in
 * all of them: as a desktop popup, a toast, or both. Mounted once, in a workspace's layout and
 * in Profile's, which load it after the page. Draws nothing.
 */
export const NotificationAlerts = () => {
  const { data } = useInbox();
  const known = useRef<Known | null>(null);
  const popUp = useDesktopPopups();
  const toast = useNotificationToasts();

  usePersonUpdates(useWorkspaces()?.personal === true);

  const tell = useEffectEvent((arrival: Arrival) => {
    void popUp(arrival);
    toast(arrival);
  });

  useEffect(() => {
    if (!data) return;

    const next = arrivalsSince(known.current, data);

    known.current = next.known;

    for (const arrival of next.arrivals)
      if (!('notification' in arrival) || !unreadAgain.has(arrival.notification.id)) tell(arrival);
  }, [data]);

  return null;
};
