import type { PersonalIdentity } from '@erxes/core-contract';
import { isApiError, orpc } from '@erxes/core-contract/client';
import { IconArrowDown } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, Spinner } from 'erxes-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OutOfCredits } from '~/modules/assistant/RunNotices';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { personalAskState } from './personalChatState';
import { type ChatContext, PersonalComposer } from './PersonalComposer';
import { PersonalMessages } from './PersonalMessages';
import { usePayingWorkspace } from './personalModel';
import { usePersonalHistory, usePersonalSend } from './usePersonalChat';

const NO_CONTEXT: ChatContext = { selected: [], lookup: '' };

/** Follows the bottom of the transcript unless the reader scrolls up to read earlier messages. */
const useStickToBottom = () => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [away, setAway] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;

    if (!viewport || !content) return undefined;

    const follow = new ResizeObserver(() => {
      if (pinnedRef.current) viewport.scrollTop = viewport.scrollHeight;
    });

    follow.observe(content);
    follow.observe(viewport);

    return () => follow.disconnect();
  }, []);

  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;

    pinnedRef.current = distance < 48;
    setAway(distance > 160);
  };

  const jumpToLatest = () => {
    pinnedRef.current = true;
    setAway(false);
    viewportRef.current?.scrollTo({
      top: viewportRef.current.scrollHeight,
      behavior: 'smooth',
    });
  };

  return { viewportRef, contentRef, onScroll, away, jumpToLatest };
};

/** Floating button to jump back to the latest message after scrolling up. */
const LatestButton = ({ onClick }: { onClick: () => void }) => {
  const { t } = useTranslation('assistant');

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background/85 shadow-md backdrop-blur-md">
      <Button variant="outline" size="sm" onClick={onClick}>
        <IconArrowDown className="size-3.5" />
        {t('latest', 'Latest')}
      </Button>
    </div>
  );
};

/** Scrollable transcript area that follows the bottom and offers a jump-to-latest pill. */
const TranscriptViewport = ({
  loading,
  children,
}: {
  loading: boolean;
  children: React.ReactNode;
}) => {
  const { viewportRef, contentRef, onScroll, away, jumpToLatest } = useStickToBottom();

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={viewportRef}
        onScroll={onScroll}
        data-keeps-scroll
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        <div ref={contentRef} className="flex min-h-full min-w-0 flex-col">
          {loading ? (
            <div className="m-auto flex justify-center p-8">
              <Spinner />
            </div>
          ) : (
            children
          )}
        </div>
      </div>
      {away && <LatestButton onClick={jumpToLatest} />}
    </div>
  );
};

const SendFailure = ({ error }: { error: Error | null }) =>
  isApiError(error, 'OUT_OF_AI_CREDITS') ? (
    <OutOfCredits buyUrl={error.data.buyUrl} />
  ) : (
    <ErrorLine error={error} />
  );

/**
 * One conversation; `initialMessage` starts the message box (a new one mounts for a new
 * question) and a sent message opens its conversation.
 */
const PersonalConversation = ({
  person,
  id,
  initialMessage,
  onThread,
}: {
  person: PersonalIdentity;
  id: string | null;
  initialMessage: string;
  onThread: (id: string) => void;
}) => {
  const [message, setMessage] = useState(initialMessage);
  const [context, setContext] = useState(NO_CONTEXT);
  const clearAsk = useSetAtom(personalAskState);
  const chat = usePersonalHistory(id);
  const paying = usePayingWorkspace(person);

  const send = usePersonalSend((sent) => {
    setMessage('');
    setContext(NO_CONTEXT);
    clearAsk(null);
    onThread(sent);
  });

  const hasMessages = (chat.data?.messages.length ?? 0) > 0 || send.isPending;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TranscriptViewport loading={Boolean(id && chat.isPending)}>
        <PersonalMessages
          person={person}
          data={chat.data}
          sending={send.isPending ? send.variables.message : null}
        />
      </TranscriptViewport>
      <div
        className={cn(
          'relative grid gap-2 p-3',
          hasMessages &&
            'before:pointer-events-none before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-linear-to-t before:from-background before:to-transparent',
        )}
      >
        <SendFailure error={chat.error ?? send.error} />
        <PersonalComposer
          person={person}
          message={message}
          onMessage={setMessage}
          context={context}
          onContext={setContext}
          sending={send.isPending}
          onSend={() =>
            send.mutate({
              message,
              threadId: id ?? undefined,
              revision: chat.data?.revision,
              organizationIds: context.selected,
              lookup: context.lookup,
              workspaceId: paying?.orgId,
            })
          }
        />
      </div>
    </div>
  );
};

/**
 * The person's chat with their own assistant, on Profile and in a workspace's floating panel.
 * A question asked elsewhere (`personalAskState`) starts a fresh message box. Creating a first
 * thread keeps the mounted conversation so the reply appears smoothly without a flash.
 */
export const PersonalChat = ({
  person,
  id,
  onThread,
}: {
  person: PersonalIdentity;
  id: string | null;
  onThread: (id: string) => void;
}) => {
  const ask = useAtomValue(personalAskState);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const sessionKey = id && id === createdId ? `new:${ask ?? ''}` : `${id ?? 'new'}:${ask ?? ''}`;

  return (
    <PersonalConversation
      key={sessionKey}
      person={person}
      id={id}
      initialMessage={ask ?? ''}
      onThread={(sent) => {
        if (id === null) setCreatedId(sent);

        onThread(sent);
      }}
    />
  );
};

/** Reads the person's profile and mounts their own assistant chat inside a panel or tile. */
export const PersonalChatLoader = ({
  thread,
  onThread,
}: {
  thread: string | null;
  onThread: (id: string) => void;
}) => {
  const person = useQuery(orpc.personal.get.queryOptions({ retry: false }));

  if (person.isPending) return <Spinner className="m-auto" />;

  if (person.isError) return <ErrorLine error={person.error} />;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <PersonalChat person={person.data} id={thread} onThread={onThread} />
    </div>
  );
};
