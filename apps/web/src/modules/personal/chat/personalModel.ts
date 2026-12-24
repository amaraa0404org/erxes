import type { PersonalIdentity } from '@erxes/core-contract';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { useAtomValue } from 'jotai';
import { providerName } from '~/modules/assistant/providers';
import { lastWorkspaceState } from '~/modules/workspaces/workspaces';

/** What answers the person: the model they chose, or the server's Erxes AI; null when neither. */
export const modelNameOf = (person: PersonalIdentity) =>
  person.assistantModel ?? (person.erxesAi ? providerName('erxes') : null);

/** The workspace whose credits pay: the open one, or on Profile the one they were in last. */
export const usePayingWorkspace = (person: PersonalIdentity) => {
  const last = useAtomValue(lastWorkspaceState);

  if (person.assistantModel || !person.erxesAi) return null;

  const wanted = workspaceOrgId ?? last;

  return person.organizations.find(({ orgId }) => orgId === wanted) ?? person.organizations[0];
};
