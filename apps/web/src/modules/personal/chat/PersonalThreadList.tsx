import { IconChevronDown, IconMessageCircle, IconTrash } from '@tabler/icons-react';
import { Button, cn, IconTip, Popover, Spinner, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { usePersonalRemove, usePersonalThreads } from './usePersonalChat';

type Thread = NonNullable<ReturnType<typeof usePersonalThreads>['data']>[number];

/** One conversation to open, and deleting it once the person confirms. */
const ThreadRow = ({
  thread,
  current,
  onOpen,
  onRemove,
  removing,
}: {
  thread: Thread;
  current: boolean;
  onOpen: () => void;
  onRemove: () => void;
  removing: boolean;
}) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const label = t('deleteChat', { name: thread.title });

  return (
    <li
      className={cn(
        'group flex min-w-0 items-center gap-1 rounded-md pr-1 hover:bg-accent',
        current && 'bg-accent',
      )}
    >
      <button
        type="button"
        aria-current={current || undefined}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm outline-none focus-visible:shadow-focus"
      >
        <IconMessageCircle aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      </button>
      <IconTip label={label}>
        <Button
          variant="ghost"
          size="xs"
          tone="muted"
          aria-label={label}
          disabled={removing}
          className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          onClick={() =>
            void confirm({
              message: label,
              options: { description: t('deleteChatHelp'), okLabel: t('delete') },
            }).then(onRemove)
          }
        >
          <IconTrash />
        </Button>
      </IconTip>
    </li>
  );
};

/** The person's conversations, the open one marked. */
export const PersonalThreadList = ({
  current,
  onOpen,
  onRemoved,
}: {
  current: string | null;
  onOpen: (id: string) => void;
  onRemoved: (id: string) => void;
}) => {
  const { t } = useTranslation('personal');
  const threads = usePersonalThreads();
  const remove = usePersonalRemove(onRemoved);

  if (threads.isPending) return <Spinner className="m-4" />;

  return (
    <div className="grid gap-1">
      <ErrorLine error={threads.error ?? remove.error} />
      {threads.data?.length ? (
        <ul aria-label={t('recent')} className="flex flex-col gap-0.5">
          {threads.data.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              current={thread.id === current}
              onOpen={() => onOpen(thread.id)}
              onRemove={() => remove.mutate({ id: thread.id })}
              removing={remove.isPending}
            />
          ))}
        </ul>
      ) : (
        <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('noChats')}</p>
      )}
    </div>
  );
};

/** The open conversation's title; opens the list to switch to another. */
export const PersonalThreadSwitcher = ({
  current,
  onOpen,
  className,
}: {
  current: string | null;
  onOpen: (id: string | null) => void;
  className?: string;
}) => {
  const { t } = useTranslation('personal');
  const [shown, setShown] = useState(false);
  const title = usePersonalThreads().data?.find(({ id }) => id === current)?.title ?? t('fresh');

  const pick = (id: string | null) => {
    setShown(false);
    onOpen(id);
  };

  return (
    <Popover open={shown} onOpenChange={setShown}>
      <Popover.Trigger
        aria-label={t('switchChat', { name: title })}
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn('h-7 max-w-full min-w-0 justify-start', className)}
          />
        }
      >
        <span className="min-w-0 truncate font-semibold">{title}</span>
        <IconChevronDown aria-hidden className="shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Content align="start" className="max-h-96 w-72 overflow-y-auto">
        <PersonalThreadList
          current={current}
          onOpen={pick}
          onRemoved={(id) => id === current && pick(null)}
        />
      </Popover.Content>
    </Popover>
  );
};
