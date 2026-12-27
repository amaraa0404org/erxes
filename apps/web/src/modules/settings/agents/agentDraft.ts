import type { AgentSettings } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type SavedAgent, useRefreshAgent } from './savedAgent';
import { useFailed } from './useFailed';

/** What the form edits. Its look and whether it is paused are saved where they are changed. */
const FIELDS = [
  'name',
  'instructions',
  'provider',
  'model',
  'portalId',
  'web',
  'memory',
  'inTeam',
  'monthlyTokenLimit',
] as const satisfies (keyof AgentSettings)[];

type Changes = Partial<AgentSettings>;

/** The fields of `draft` that `saved` has otherwise. */
const changesOf = (saved: AgentSettings, draft: AgentSettings) =>
  FIELDS.reduce<Changes>(
    (changes, field) =>
      draft[field] === saved[field] ? changes : Object.assign(changes, { [field]: draft[field] }),
    {},
  );

/**
 * An agent's settings while someone edits them. Only what they changed is theirs: the rest follows
 * the agent as it is read again, and a save sends the changed fields alone.
 */
export const useAgentDraft = (agent: SavedAgent) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { toast } = useToast();
  const refresh = useRefreshAgent(agent.id);
  const [edits, setEdits] = useState<Changes>({});
  const draft: AgentSettings = { ...agent, ...edits };
  const changes = changesOf(agent, draft);
  const complete = Boolean(draft.name.trim() && draft.instructions.trim());

  const update = useMutation(
    orpc.agents.update.mutationOptions({
      onSuccess: async (saved) => {
        toast({ title: t('saved', 'Saved') });
        await refresh();
        // What was typed while it saved stays.
        setEdits((was) => changesOf(saved, { ...saved, ...was }));
      },
      onError: useFailed(),
    }),
  );

  return {
    draft,
    dirty: Object.keys(changes).length > 0,
    complete,
    saving: update.isPending,
    change: (next: AgentSettings) => setEdits(changesOf(agent, next)),
    discard: () => setEdits({}),
    save: () => update.mutate({ id: agent.id, ...changes }),
  };
};
