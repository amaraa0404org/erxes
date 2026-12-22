import { IconPlus } from '@tabler/icons-react';
import { Button, IconTip } from 'erxes-ui';
import { useAtom, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import {
  personalAskState,
  personalPanelThreadState,
} from '~/modules/personal/chat/personalChatState';
import { PersonalChatLoader } from '~/modules/personal/chat/PersonalConversation';
import { PersonalThreadSwitcher } from '~/modules/personal/chat/PersonalThreadList';
import { RecordSidePanel } from '~/modules/side-panel/RecordSidePanel';
import { ASSISTANT_WIDTH, assistantOpenState, assistantWidthState } from './assistantState';
import { ASSISTANT_PANEL_CLASS, focusAssistantToggle } from './panelFrame';
import { PanelEdgeActions } from './PanelHeader';

/** Profile's assistant page with the panel's conversation open. */
const pageOf = (thread: string | null) =>
  thread ? paths.personal.assistantThread(thread) : paths.personal.assistant;

/**
 * With linked organisations the assistant is the person's own: their conversations float over
 * the workspace, Expand opens them on Profile, and nothing here changes the address.
 */
export const PersonalAssistantPanel = ({ open }: { open: boolean }) => {
  const { t } = useTranslation('assistant');
  const [width, setWidth] = useAtom(assistantWidthState);
  const setOpen = useSetAtom(assistantOpenState);
  const [thread, setThread] = useAtom(personalPanelThreadState);
  const clearAsk = useSetAtom(personalAskState);

  const close = () => {
    setOpen(false);
    focusAssistantToggle();
  };

  const actions = (
    <>
      <IconTip label={t('new-chat', 'New chat')}>
        <Button
          variant="ghost"
          size="icon"
          tone="muted"
          aria-label={t('new-chat', 'New chat')}
          onClick={() => {
            clearAsk(null);
            setThread(null);
          }}
        >
          <IconPlus className="size-4" />
        </Button>
      </IconTip>
      <PanelEdgeActions
        onExpand={() => {
          setOpen(false);
          window.location.assign(pageOf(thread));
        }}
        onClose={close}
      />
    </>
  );

  return (
    <RecordSidePanel
      id="assistant-panel"
      label={t('title', 'Assistant')}
      hidden={!open}
      className={ASSISTANT_PANEL_CLASS}
      width={width}
      maxWidth={ASSISTANT_WIDTH.max}
      onWidthChange={setWidth}
      expanded={false}
      expandable={false}
    >
      <RecordSidePanel.Header
        className="border-border/50 bg-background/80 backdrop-blur-xl"
        title={<PersonalThreadSwitcher current={thread} onOpen={setThread} />}
        heading={false}
        actions={actions}
      />
      <PersonalChatLoader thread={thread} onThread={setThread} />
    </RecordSidePanel>
  );
};
