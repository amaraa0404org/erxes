import type { AssistantMessagePart } from '@erxes/core-contract';
import { IconRefresh } from '@tabler/icons-react';
import { cn, lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AgentByline, BESIDE_FACE } from './AgentByline';
import { CopyButton } from './CopyButton';
import { IconAction } from './IconAction';
import { PageActionCard } from './PageActionCard';
import { Reply, type ReplyActions } from './Reply';
import { RunTrace } from './RunTrace';
import { useSharedChat } from './sharedChat';
import type { ActivityRow } from './stepLabels';
import { ThinkingLine } from './ThinkingLine';
import { replyText, type TranscriptMessage, type TranscriptRow } from './transcriptRows';

const ArtifactRow = lazyNamed(() => import('./artifacts/ArtifactCard'), 'ArtifactRow');

export interface TranscriptActions extends ReplyActions {
  busy: boolean;
  /** Sends a message again, with other words; undefined where nothing is sent again. */
  onResend?: (parts: AssistantMessagePart[]) => void;
  /** Asks the last message again; undefined when there is none to ask. */
  onRegenerate?: (() => void) | undefined;
}

type ShownRow = Exclude<TranscriptRow, ActivityRow>;

const isActivity = (row: TranscriptRow): row is ActivityRow =>
  row.kind === 'thinking' || row.kind === 'steps';

const Row = ({
  row,
  last,
  superseded,
  actions,
}: {
  row: ShownRow;
  last: boolean;
  superseded: boolean;
  actions: TranscriptActions;
}) => {
  switch (row.kind) {
    case 'text':
      return (
        <Reply
          text={row.text}
          state={{
            streaming: row.streaming,
            working: last && actions.busy,
            live: last && !actions.busy,
            superseded,
          }}
          actions={actions}
        />
      );
    case 'artifact':
      return (
        <LoadingBoundary fallback={<Spinner />}>
          <ArtifactRow artifact={row.artifact} rowKey={row.key} />
        </LoadingBoundary>
      );
    case 'pageAction':
      return <PageActionCard action={row.action} rowKey={row.key} />;
  }
};

export const WorkingRow = ({ label }: { label: string }) => (
  <p className="py-1">
    <ThinkingLine label={label} />
  </p>
);

/** Under a finished reply: copies it, and asks for the latest one again. */
const TurnActions = ({
  text,
  last,
  onRegenerate,
}: {
  text: string;
  last: boolean;
  onRegenerate: (() => void) | undefined;
}) => {
  const { t } = useTranslation('assistant');

  if (!text && !onRegenerate) return null;

  return (
    <div
      className={cn(
        '-mt-1.5 -ml-1.5 flex text-muted-foreground transition-opacity',
        !last && 'opacity-0 group-hover/turn:opacity-100 focus-within:opacity-100',
      )}
    >
      {text && <CopyButton text={text} />}
      {onRegenerate && (
        <IconAction label={t('regenerate', 'Regenerate')} onClick={onRegenerate}>
          <IconRefresh className="size-3.5" />
        </IconAction>
      )}
    </div>
  );
};

export const AssistantTurn = ({
  message: { rows, startedAt, endedAt },
  last,
  actions,
}: {
  message: Extract<TranscriptMessage, { role: 'assistant' }>;
  last: boolean;
  actions: TranscriptActions;
}) => {
  const shared = useSharedChat();
  const working = last && actions.busy;
  const activity = rows.filter(isActivity);
  const shown = rows.filter((row): row is ShownRow => !isActivity(row));
  const lastText = shown.findLast((row) => row.kind === 'text')?.key;
  const text = replyText(rows);

  return (
    <article
      aria-busy={working}
      className={cn('group/turn flex min-w-0 flex-col gap-3', shared && BESIDE_FACE)}
    >
      <AgentByline />
      <RunTrace rows={activity} live={working} startedAt={startedAt} endedAt={endedAt} />
      {shown.map((row) => (
        <div key={row.key} data-row={row.key}>
          <Row
            row={row}
            last={last}
            superseded={row.kind === 'text' && row.key !== lastText}
            actions={actions}
          />
        </div>
      ))}
      {!working && (
        <TurnActions
          text={text}
          last={last}
          onRegenerate={last ? actions.onRegenerate : undefined}
        />
      )}
    </article>
  );
};
