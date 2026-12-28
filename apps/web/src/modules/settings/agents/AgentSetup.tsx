import { orpc } from '@erxes/core-contract/client';
import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useLeaveWarning } from '~/lib/useLeaveWarning';
import { EditableAgentBloub } from '~/modules/assistant/AgentBloub';
import { useAgentDraft } from './agentDraft';
import { AgentMoreOptions } from './AgentMoreOptions';
import { AgentPluginSections } from './AgentPluginParts';
import { BriefFields } from './BriefFields';
import { type SavedAgent, useRefreshAgent } from './savedAgent';
import { useFailed } from './useFailed';

const DeleteAgent = ({ agent }: { agent: SavedAgent }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const navigate = useNavigate();
  const refresh = useRefreshAgent(agent.id);
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.agents.remove.mutationOptions({
      onSuccess: () => {
        void refresh();
        void navigate(paths.home);
      },
      onError: useFailed(),
    }),
  );

  return (
    <Button
      variant="ghost"
      tone="destructive"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-confirm', 'Delete {{name}}?', { name: agent.name }),
          options: {
            okLabel: t('remove', 'Delete'),
            variants: { ok: 'destructive' },
          },
        }).then(() => remove.mutate({ id: agent.id }))
      }
    >
      <IconTrash />
      {t('remove', 'Delete')}
    </Button>
  );
};

/** Its job: the brief, the folded options, and what each plugin sets for it. */
export const AgentSetup = ({ agent }: { agent: SavedAgent }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { draft, dirty, complete, saving, change, discard, save } = useAgentDraft(agent);

  useLeaveWarning(dirty);

  return (
    <div className="space-y-4">
      <BriefFields
        draft={draft}
        face={<EditableAgentBloub agent={agent} canManage size="lg" />}
        onChange={change}
      />
      <AgentMoreOptions draft={draft} used={agent.usedThisMonth} onChange={change} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DeleteAgent agent={agent} />
        <div className="ml-auto flex items-center gap-2">
          {dirty && (
            <>
              <output className="text-xs text-muted-foreground">
                {t('unsaved', 'Unsaved changes')}
              </output>
              <Button variant="ghost" disabled={saving} onClick={discard}>
                {t('discard', 'Discard')}
              </Button>
            </>
          )}
          <Button pending={saving} disabled={!dirty || !complete} onClick={save}>
            {t('save', 'Save')}
          </Button>
        </div>
      </div>
      <AgentPluginSections agentId={agent.id} />
    </div>
  );
};
