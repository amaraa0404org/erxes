import type { AssistantAppearance } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { avatarOf } from '~/modules/assistant/AgentBloub';

/** What it does until someone writes it a job in its settings: what the team asks. */
const ANY_JOB = 'Help the team with the work they give you.';

/** Makes an AI employee of the team and opens its page. */
export const useHire = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { toast } = useToast();
  const navigate = useNavigate();
  const client = useQueryClient();

  const create = useMutation(
    orpc.agents.create.mutationOptions({
      onSuccess: (agent) => {
        void client.invalidateQueries({ queryKey: orpc.agents.list.key() });
        void client.invalidateQueries({ queryKey: orpc.users.key() });
        void navigate(paths.aiTeam.of(agent.id));
      },
      onError: (failure) =>
        toast({
          variant: 'destructive',
          title: t('create-failed', 'Could not make it'),
          description: messageOf(failure),
        }),
    }),
  );

  const hire = ({
    name,
    look,
    role,
  }: {
    name: string;
    look: AssistantAppearance;
    role: string;
  }) => {
    create.mutate({
      name,
      instructions: ANY_JOB,
      ...avatarOf(look),
      provider: null,
      model: null,
      portalId: null,
      web: false,
      memory: true,
      inTeam: true,
      monthlyTokenLimit: null,
      role,
    });
  };

  return { hire, pending: create.isPending || create.isSuccess };
};
