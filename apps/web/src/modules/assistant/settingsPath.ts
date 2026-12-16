import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

/**
 * Where Assistant settings opens: the model for a manager, else the assistant's look; with
 * linked organisations the look is the person's own, so the workspace's AI employees.
 */
export const useAssistantSettingsPath = () => {
  const manages = useCan()('assistant.manage');
  const personal = useWorkspaces()?.enabled === true;

  if (manages) return paths.settings.assistantModel;

  return personal ? paths.settings.agents : paths.settings.assistantLook;
};

/**
 * Where Memory & skills opens: the acting AI employee's memory, else the assistant's; with
 * linked organisations that is the person's own, on Profile.
 */
export const useMemoryPath = (actsAs: string | null) => {
  const manages = useCan()('assistant.manage');
  const personal = useWorkspaces()?.enabled === true;

  const agents = useQuery({
    ...orpc.agents.list.queryOptions(),
    enabled: actsAs !== null && manages,
  });

  const agent = agents.data?.data.find((row) => row.userId === actsAs);

  if (agent) return paths.settings.agentTab(agent.id, 'memory');

  return personal ? paths.personal.notes : paths.settings.assistantMemory;
};
