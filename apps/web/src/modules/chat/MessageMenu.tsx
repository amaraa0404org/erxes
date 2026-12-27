import type { ChatMessage } from '@erxes/core-contract';
import { IconCopy, IconPencil, IconPin, IconPinnedOff, IconTrash } from '@tabler/icons-react';
import { DropdownMenu, useConfirm, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSession } from '~/modules/auth/session';
import { useMessageActions } from './useChat';

/** What can be done with a message. Loaded when its menu opens. */
export const MessageMenu = ({
  message,
  canManage,
  onEdit,
}: {
  message: ChatMessage;
  canManage: boolean;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('chat');
  const { user } = useSession();
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const { pin, remove } = useMessageActions();
  const mine = message.userId === user.id;
  const pinned = message.pinnedAt !== null;

  const onDelete = async () => {
    await confirm({ message: t('delete-confirm', 'Delete this message for everyone?') });
    remove.mutate({ id: message.id });
  };

  return (
    <>
      {mine && message.source === 'erxes' && (
        <DropdownMenu.Item onClick={onEdit}>
          <IconPencil />
          {t('edit', 'Edit message')}
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Item onClick={() => pin.mutate({ id: message.id, pinned: !pinned })}>
        {pinned ? <IconPinnedOff /> : <IconPin />}
        {pinned ? t('unpin', 'Unpin') : t('pin', 'Pin to channel')}
      </DropdownMenu.Item>
      <DropdownMenu.Item
        onClick={() =>
          void navigator.clipboard
            .writeText(message.body)
            .then(() => toast({ title: t('copied', 'Copied') }))
        }
      >
        <IconCopy />
        {t('copy-text', 'Copy text')}
      </DropdownMenu.Item>
      {(mine || canManage) && (
        <>
          <DropdownMenu.Separator />
          <DropdownMenu.Item variant="destructive" onClick={() => void onDelete()}>
            <IconTrash />
            {t('delete', 'Delete message')}
          </DropdownMenu.Item>
        </>
      )}
    </>
  );
};
