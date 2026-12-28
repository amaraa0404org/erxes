import { orpc } from '@erxes/core-contract/client';
import { IconPlayerPause, IconPlayerPlay } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, IconTip, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useCan } from '~/modules/auth/session';
import { type SavedAgent, useRefreshAgent } from './savedAgent';
import { useFailed } from './useFailed';

type Pausable = Pick<SavedAgent, 'id' | 'name' | 'paused'>;

const usePause = ({ id, name, paused }: Pausable) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { toast } = useToast();
  const refresh = useRefreshAgent(id);

  const update = useMutation(
    orpc.agents.update.mutationOptions({
      onSuccess: (saved) => {
        toast({
          title: saved.paused
            ? t('is-paused', '{{name}} is paused', { name })
            : t('resumed', '{{name}} is back at work', { name }),
        });

        return refresh();
      },
      onError: useFailed(),
    }),
  );

  return { pending: update.isPending, toggle: () => update.mutate({ id, paused: !paused }) };
};

/** Stops the agent from starting anything new, or lets it start again. */
export const PauseButton = ({ agent }: { agent: Pausable }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { pending, toggle } = usePause(agent);

  if (agent.paused)
    return (
      <Button variant="outline" size="sm" pending={pending} onClick={toggle}>
        <IconPlayerPlay />
        {t('resume', 'Resume')}
      </Button>
    );

  const pause = t('pause', 'Pause');

  return (
    <IconTip label={pause}>
      <Button
        variant="ghost"
        size="icon"
        tone="muted"
        aria-label={pause}
        disabled={pending}
        onClick={toggle}
      >
        <IconPlayerPause />
      </Button>
    </IconTip>
  );
};

/** Over a chat with a paused agent, with the way to resume it for who manages it. */
export const PausedBar = ({ agent }: { agent: Pausable }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const manages = useCan()('assistant.manage');

  if (!agent.paused) return null;

  return (
    <output className="flex min-h-11 items-center justify-between gap-3 border-b bg-muted/50 px-5 py-2 text-sm text-muted-foreground">
      <span className="flex min-w-0 items-center gap-2">
        <IconPlayerPause aria-hidden className="size-4 shrink-0" />
        <span className="truncate">
          {t('is-paused', '{{name}} is paused', { name: agent.name })}
        </span>
      </span>
      {manages && <PauseButton agent={agent} />}
    </output>
  );
};
