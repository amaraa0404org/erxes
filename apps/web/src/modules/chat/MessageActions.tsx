import type { ChatMessage } from '@erxes/core-contract';
import { IconArrowBackUp, IconDots, IconMessageReply } from '@tabler/icons-react';
import { Button, DropdownMenu, IconTip, lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EmojiPicker } from './EmojiPicker';
import { useReplying } from './Quote';
import { useMessageActions } from './useChat';

const MessageMenu = lazyNamed(() => import('./MessageMenu'), 'MessageMenu');

/** Reactions one click away, over every message. */
const QUICK_REACTIONS = ['👍', '❤️', '😂'];

const MoreMenu = (props: { message: ChatMessage; canManage: boolean; onEdit: () => void }) => {
  const { t } = useTranslation('chat');

  return (
    <DropdownMenu>
      <IconTip label={t('more', 'More')}>
        <DropdownMenu.Trigger
          render={<Button variant="ghost" size="icon" aria-label={t('more', 'More')} />}
        >
          <IconDots />
        </DropdownMenu.Trigger>
      </IconTip>
      <DropdownMenu.Content align="end">
        <LoadingBoundary fallback={<Spinner size="sm" className="mx-auto my-2" />}>
          <MessageMenu {...props} />
        </LoadingBoundary>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/** The toolbar that floats over a message on hover: quick reactions, reply and more. */
export const MessageActions = ({
  message,
  canManage,
  inThread,
  onReply,
  onEdit,
}: {
  message: ChatMessage;
  canManage: boolean;
  inThread: boolean;
  onReply: () => void;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('chat');
  const { react } = useMessageActions();
  const { reply } = useReplying(message.channelId, undefined);
  const onReact = (emoji: string) => react.mutate({ id: message.id, emoji });

  return (
    <div className="absolute -top-4 right-4 z-10 flex items-center gap-0.5 rounded-lg border bg-background p-0.5 opacity-0 shadow-sm transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
      {QUICK_REACTIONS.map((emoji) => (
        <IconTip key={emoji} label={t('react-with', 'React with {{emoji}}', { emoji })}>
          <button
            type="button"
            aria-label={t('react-with', 'React with {{emoji}}', { emoji })}
            className="flex size-7 items-center justify-center rounded-md text-base hover:bg-accent"
            onClick={() => onReact(emoji)}
          >
            {emoji}
          </button>
        </IconTip>
      ))}
      <EmojiPicker onPick={onReact} label={t('add-reaction', 'Add reaction')} />
      {!inThread && (
        <>
          <IconTip label={t('reply', 'Reply')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('reply', 'Reply')}
              onClick={() => reply(message)}
            >
              <IconArrowBackUp />
            </Button>
          </IconTip>
          <IconTip label={t('reply-in-thread', 'Reply in thread')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('reply-in-thread', 'Reply in thread')}
              onClick={onReply}
            >
              <IconMessageReply />
            </Button>
          </IconTip>
        </>
      )}
      <MoreMenu message={message} canManage={canManage} onEdit={onEdit} />
    </div>
  );
};
