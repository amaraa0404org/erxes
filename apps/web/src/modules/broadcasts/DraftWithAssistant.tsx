import type { Broadcast } from '@erxes/core-contract';
import { IconSparkles } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAskAssistant } from '~/modules/assistant/useAskAssistant';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

/**
 * Opens the assistant on a new chat about this draft, after `prepare` saves the editor's
 * changes so the assistant reads what the member sees. The assistant writes; the member sends.
 */
export const DraftWithAssistant = ({
  broadcast,
  prepare,
}: {
  broadcast: Broadcast;
  prepare: () => Promise<void>;
}) => {
  const { t } = useTranslation('broadcasts');
  const request = useAskAssistant();
  const personal = useWorkspaces()?.personal;

  if (!request || broadcast.status !== 'draft') return null;

  const ask = async () => {
    try {
      await prepare();
    } catch {
      // The save's own error shows.
      return;
    }

    if (personal) {
      request(
        t(
          'personal-draft',
          'Help me write a {{channel}} broadcast. Ask me about the audience and the message.',
          { channel: broadcast.channel },
        ),
      );

      return;
    }

    request(
      t(
        'assistant-request',
        'Help me draft the {{channel}} broadcast “{{name}}” (id {{id}}). Read it, then ask me what it should say and who it is for.',
        { channel: broadcast.channel, name: broadcast.name, id: broadcast.id },
      ),
    );
  };

  return (
    <Button variant="outline" onClick={() => void ask()}>
      <IconSparkles />
      {t('draft-with-assistant', 'Draft with assistant')}
    </Button>
  );
};
