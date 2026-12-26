import type { AssistantAction } from '@erxes/core-contract';

import { lazyNamed, LoadingBoundary } from 'erxes-ui';
import { Markdown } from './Markdown';
import { hasUi, withoutPartialTag, withoutUi } from './ui/blocks';
import type { UiStage } from './ui/host';

const UiReply = lazyNamed(() => import('./ui/UiReply'), 'UiReply');

export interface ReplyState {
  streaming: boolean;
  working: boolean;
  live: boolean;
  superseded: boolean;
}

export interface ReplyActions {
  onAction: (action: AssistantAction, label: string) => void;
  onAsk: (text: string) => void;
}

export const Reply = ({
  text,
  state,
  actions,
  stage = null,
}: {
  text: string;
  state: ReplyState;
  actions: ReplyActions;
  stage?: UiStage | null;
}) => {
  if (!hasUi(text)) {
    return <Markdown text={withoutPartialTag(text, state.streaming)} streaming={state.streaming} />;
  }

  return (
    <LoadingBoundary fallback={<Markdown text={withoutUi(text)} streaming={state.streaming} />}>
      <UiReply text={text} state={state} actions={actions} stage={stage} />
    </LoadingBoundary>
  );
};
