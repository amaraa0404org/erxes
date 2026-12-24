import { useSetAtom } from 'jotai';
import { useCan } from '~/modules/auth/session';
import {
  personalAskState,
  personalPanelThreadState,
} from '~/modules/personal/chat/personalChatState';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { assistantAskState, assistantOpenState, newChatAction } from './assistantState';
import { useNewPageChat } from './page/usePageChat';
import { useOnAssistantPage } from './useOnAssistantPage';

/**
 * Asks the assistant a question in a new chat. With linked organisations that is the person's
 * own assistant, whose panel opens with the question ready to send.
 */
export const useAskAssistant = () => {
  const personal = useWorkspaces()?.personal;
  const allowed = useCan()('assistant.chat') || personal;
  const onPage = useOnAssistantPage();
  const setAsk = useSetAtom(assistantAskState);
  const setOpen = useSetAtom(assistantOpenState);
  const newChat = useSetAtom(newChatAction);
  const newPageChat = useNewPageChat();
  const setPersonalAsk = useSetAtom(personalAskState);
  const setPersonalThread = useSetAtom(personalPanelThreadState);

  const ask = (text: string) => {
    if (personal) {
      setPersonalThread(null);
      setPersonalAsk(text);
      setOpen(true);

      return;
    }

    if (onPage) {
      newPageChat();
    } else {
      newChat();
      setOpen(true);
    }

    setAsk(text);
  };

  return allowed ? ask : null;
};
