import type { PendingInvitation } from '@erxes/core-contract';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InvitationCard } from '~/modules/workspaces/InvitationCard';
import { useMovingRows } from './useMovingRows';

/** One that was joined, and where it stood, since the feed holds it no more. */
interface Joined {
  invitation: PendingInvitation;
  at: number;
}

/**
 * The invitations waiting for the person, soonest over first. One they join keeps its place and
 * offers the way in for as long as the list is open.
 */
export const Invitations = ({
  waiting,
  onOpen,
}: {
  waiting: PendingInvitation[];
  onOpen?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const [joined, setJoined] = useState<Joined[]>([]);
  const isJoined = (orgId: string) => joined.some(({ invitation }) => invitation.orgId === orgId);
  const shown = waiting.filter(({ orgId }) => !isJoined(orgId));

  for (const { invitation, at } of joined) shown.splice(at, 0, invitation);

  const rows = useMovingRows(shown.map((invitation) => ({ ...invitation, id: invitation.orgId })));

  if (!rows.length) return null;

  return (
    <ul aria-label={t('invitations', { count: shown.length })}>
      {rows.map(({ item, arriving, leaving }, at) => (
        <li
          key={item.id}
          className="moving-row"
          data-arriving={arriving || undefined}
          data-leaving={leaving || undefined}
        >
          <div>
            <div className="px-2 pb-2">
              <InvitationCard
                invitation={item}
                joined={isJoined(item.orgId)}
                onJoined={() => setJoined([...joined, { invitation: item, at }])}
                onOpen={onOpen}
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};
