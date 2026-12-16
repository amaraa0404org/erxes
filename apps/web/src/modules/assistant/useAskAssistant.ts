import { paths } from '~/lib/paths';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useSetAtom } from 'jotai';
import { useCan } from '~/modules/auth/session';
import { assistantAskState, assistantOpenState, newChatAction } from './assistantState';
import { useNewPageChat } from './page/usePageChat';
import { useOnAssistantPage } from './useOnAssistantPage';

export const useAskAssistant = () => {
  const personal = useWorkspaces()?.enabled;
  const allowed = useCan()('assistant.chat') || personal;
  const onPage = useOnAssistantPage();
  const setAsk = useSetAtom(assistantAskState);
  const setOpen = useSetAtom(assistantOpenState);
  const newChat = useSetAtom(newChatAction);
  const newPageChat = useNewPageChat();

  const ask = (text: string) => {
    if (personal) {
      window.location.assign(paths.personal.assistant + '#ask=' + encodeURIComponent(text));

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
