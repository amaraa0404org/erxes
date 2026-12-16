import type { PersonalIdentity } from '@erxes/core-contract';
import { ScrollArea, Spinner } from 'erxes-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { useState } from 'react';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { personalAskState } from './personalChatState';
import { type ChatContext, PersonalComposer } from './PersonalComposer';
import { PersonalMessages } from './PersonalMessages';
import { usePersonalHistory, usePersonalSend } from './usePersonalChat';

const NO_CONTEXT: ChatContext = { selected: [], lookup: '' };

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

  const send = usePersonalSend((sent) => {
    setMessage('');
    setContext(NO_CONTEXT);
    clearAsk(null);
    onThread(sent);
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        {id && chat.isPending ? (
          <div className="flex justify-center p-8">
            <Spinner />
          </div>
        ) : (
          <PersonalMessages
            person={person}
            data={chat.data}
            sending={send.isPending ? send.variables.message : null}
          />
        )}
      </ScrollArea>
      <div className="grid gap-2 p-3">
        <ErrorLine error={chat.error ?? send.error} />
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
            })
          }
        />
      </div>
    </div>
  );
};

/**
 * The person's chat with their own assistant, on Profile and in a workspace's floating panel.
 * A question asked elsewhere (`personalAskState`) starts a fresh message box.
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

  return (
    <PersonalConversation
      key={`${id ?? ''}:${ask ?? ''}`}
      person={person}
      id={id}
      initialMessage={ask ?? ''}
      onThread={onThread}
    />
  );
};
