import type { PersonalNotification } from '@erxes/core-contract';
import { scopeCoreAddress } from '@erxes/core-contract/client';
import {
  IconBolt,
  IconBuilding,
  IconFileExport,
  IconFileImport,
  IconMail,
  IconMessage,
  IconNote,
  IconShieldLock,
  IconSparkles,
  IconUser,
  IconUserCog,
} from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { OrgLogoIcon } from '~/components/OrgLogoIcon';
import { UserAvatar } from '~/components/UserAvatar';
import { CORE_INBOX } from './memberFeed';
import { Picture, usePluginIcon } from './pluginIcons';

/** What each of erxes' own notifications is about, by the word after `core.` in its kind. */
const CORE_ICONS = new Map([
  ['assistant', IconSparkles],
  ['automation', IconBolt],
  ['chat', IconMessage],
  ['company', IconBuilding],
  ['customer', IconUser],
  ['email', IconMail],
  ['export', IconFileExport],
  ['import', IconFileImport],
  ['note', IconNote],
  ['security', IconShieldLock],
  ['user', IconUserCog],
]);

/**
 * Who a notification is from: a member's face, badged with what it is about, or for anything
 * else that alone, as the plugin's icon or erxes' own for the subject.
 */
export const NotificationFace = ({
  notification,
  sender,
}: {
  notification: PersonalNotification;
  sender: string;
}) => {
  const pluginIcon = usePluginIcon();
  const { source, kind, priority, actorType, actorAvatarUrl, orgId } = notification;
  const isImportant = priority === 'high';

  const about =
    source === CORE_INBOX
      ? (CORE_ICONS.get(kind.split('.')[1] ?? '') ?? OrgLogoIcon)
      : pluginIcon(source, notification.pluginIcon);

  if (actorType !== 'user') {
    return (
      <span
        aria-hidden
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full',
          isImportant ? 'bg-warning/15 text-warning-text' : 'bg-primary/10 text-primary-text',
        )}
      >
        <Picture of={about} className="size-4" />
      </span>
    );
  }

  return (
    <span aria-hidden className="relative size-8 shrink-0">
      <UserAvatar
        name={sender}
        src={actorAvatarUrl && scopeCoreAddress(actorAvatarUrl, orgId)}
        corners="circle"
        className="size-8"
      />
      <span
        className={cn(
          'absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full ring-2 ring-background',
          isImportant ? 'bg-warning text-background' : 'bg-muted text-muted-foreground',
        )}
      >
        <Picture of={about} className="size-2.5" />
      </span>
    </span>
  );
};
