import { isApiError, messageOf } from '@erxes/core-contract/client';
import { cn } from 'erxes-ui';
import { use } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentByline, BESIDE_FACE } from './AgentByline';
import { AgentDown, AgentRefused } from './AgentParts';
import { ChatAgentContext } from './chatAgent';
import { KeyNotice } from './KeyNotice';
import { ChatFailure, WorkspaceOutOfCredits } from './RunNotices';
import type { TranscriptFailure } from './runFailure';
import { useSharedChat } from './sharedChat';
import { WorkingRow } from './Transcript';
import type { useConversation } from './useConversation';

const RunFailure = ({
  failure,
  onRetry,
}: {
  failure: TranscriptFailure;
  /** Undefined when there is no message to send again. */
  onRetry: (() => void) | undefined;
}) => {
  const { t } = useTranslation('assistant');

  if (failure.kind === 'credits') return <WorkspaceOutOfCredits buyUrl={failure.buyUrl} />;

  return (
    <ChatFailure
      message={failure.message}
      action={onRetry && { label: t('retry', 'Try again'), onClick: onRetry }}
    />
  );
};

const SendFailure = ({ error, onRetry }: { error: Error; onRetry: () => void }) => {
  const { t } = useTranslation('assistant');
  const agent = use(ChatAgentContext);

  if (agent && isApiError(error, 'AGENT_REFUSED')) return <AgentRefused agent={agent} />;

  if (agent && (isApiError(error, 'AGENT_RUN_FAILED') || isApiError(error, 'NOT_FOUND'))) {
    return <AgentDown agent={agent} onRetry={onRetry} />;
  }

  if (
    isApiError(error, 'ASSISTANT_NO_CONNECTION') ||
    isApiError(error, 'ASSISTANT_KEY_UNREADABLE')
  ) {
    return <KeyNotice />;
  }

  return (
    <ChatFailure
      message={messageOf(error)}
      action={{ label: t('retry', 'Try again'), onClick: onRetry }}
    />
  );
};

type FooterView = Pick<
  ReturnType<typeof useConversation>,
  'busy' | 'transcript' | 'watch' | 'sendError' | 'retry'
> & {
  /** Undefined where the last message cannot be sent again. */
  askAgain?: (() => void) | undefined;
};

/** Under a chat's last message: that it works on a reply, or why the reply did not come. */
export const TranscriptFooter = ({ view }: { view: FooterView }) => {
  const { t } = useTranslation('assistant');
  const { transcript, watch } = view;
  const shared = useSharedChat();

  return (
    <>
      {view.busy && transcript.messages.at(-1)?.role !== 'assistant' && (
        <div className={cn('flex flex-col gap-2', shared && BESIDE_FACE)}>
          <AgentByline />
          <WorkingRow label={t('working', 'Working on it…')} />
        </div>
      )}
      {transcript.failure && !view.busy && (
        <RunFailure failure={transcript.failure} onRetry={view.askAgain} />
      )}
      {view.sendError && <SendFailure error={view.sendError} onRetry={view.retry} />}
      {watch.error && (
        <ChatFailure
          message={messageOf(watch.error)}
          action={{
            label: t('reload', 'Reload conversation'),
            onClick: () => void watch.refetch(),
          }}
        />
      )}
    </>
  );
};
