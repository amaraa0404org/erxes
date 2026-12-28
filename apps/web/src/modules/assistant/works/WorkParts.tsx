import type { AssistantWork } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import {
  IconAlertTriangle,
  IconCircleHalf2,
  IconCheck,
  IconLock,
  IconPlayerStop,
  IconQuestionMark,
  IconRefresh,
  IconShieldCog,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, cn, IconTip, useToast } from 'erxes-ui';
import { useLayoutEffect, useRef, useState } from 'react';
import type { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useTeamAgent } from '~/modules/settings/agents/useTeamAgent';
import { Markdown } from '../Markdown';
import { LiveDot } from './AgentSteps';
import { PermissionLabel } from './Escalation';

/** The parts of a work that its record and the member's home both draw. */
export type WorkT = ReturnType<typeof useTranslation<'common', 'assistant-work'>>['t'];

const STATES = {
  working: { variant: 'default', key: 'working', label: 'Working' },
  needs_you: { variant: 'warning', key: 'needs-you', label: 'Needs you' },
  blocked: { variant: 'destructive', key: 'blocked', label: 'Couldn’t finish' },
  done: { variant: 'success', key: 'done', label: 'Done' },
  partial: { variant: 'warning', key: 'partial', label: 'Partly done' },
  stopped: { variant: 'muted', key: 'stopped', label: 'Stopped' },
} as const;

const StatusIcon = ({ status }: { status: AssistantWork['status'] }) => {
  switch (status) {
    case 'working':
      return <LiveDot />;
    case 'needs_you':
      return <IconQuestionMark aria-hidden />;
    case 'blocked':
      return <IconAlertTriangle aria-hidden />;
    case 'done':
      return <IconCheck aria-hidden />;
    case 'partial':
      return <IconCircleHalf2 aria-hidden />;
    case 'stopped':
      return <IconPlayerStop aria-hidden />;
  }
};

export const WorkStatus = ({ work, t }: { work: AssistantWork; t: WorkT }) => {
  const state =
    work.status === 'needs_you' && !work.canAnswer
      ? { variant: 'muted' as const, key: 'cant-approve', label: 'You can’t approve' }
      : STATES[work.status];

  return (
    <Badge variant={state.variant} className="flex-none">
      <StatusIcon status={work.status} />
      {t(state.key, state.label)}
    </Badge>
  );
};

/** What a change to a work does after: the works are read again, or it says why it was refused. */
const useWorkOptions = () => {
  const client = useQueryClient();
  const { toast } = useToast();

  return {
    onSuccess: () => client.invalidateQueries({ queryKey: orpc.assistantWorks.key() }),
    onError: (error: Error) => toast({ variant: 'destructive', title: messageOf(error) }),
  };
};

export const WorkActions = ({ work, t }: { work: AssistantWork; t: WorkT }) => {
  const options = useWorkOptions();
  const stop = useMutation(orpc.assistantWorks.stop.mutationOptions(options));
  const retry = useMutation(orpc.assistantWorks.retry.mutationOptions(options));
  const open = work.status === 'working' || work.status === 'needs_you';

  return (
    <div className="ml-auto flex items-center">
      {!open && work.status !== 'done' && (
        <IconTip label={t('retry', 'Retry')}>
          <Button
            variant="ghost"
            size="icon"
            tone="muted"
            aria-label={t('retry', 'Retry')}
            disabled={retry.isPending}
            onClick={() => retry.mutate({ id: work.id })}
          >
            <IconRefresh />
          </Button>
        </IconTip>
      )}
      {open && (
        <IconTip label={t('stop', 'Stop')}>
          <Button
            variant="ghost"
            size="icon"
            tone="muted"
            aria-label={t('stop', 'Stop')}
            disabled={stop.isPending}
            onClick={() => stop.mutate({ recordType: work.recordType, recordId: work.recordId })}
          >
            <IconPlayerStop />
          </Button>
        </IconTip>
      )}
    </div>
  );
};

const Result = ({ text, t }: { text: string; t: WorkT }) => {
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);

  // Folded, it is measured again whenever its height changes, as when the formatted text arrives.
  useLayoutEffect(() => {
    const node = box.current;

    if (!node || open) return undefined;

    const measure = () => setLong(node.scrollHeight > node.clientHeight + 1);
    const resized = new ResizeObserver(measure);

    measure();
    resized.observe(node);

    return () => resized.disconnect();
  }, [open]);

  return (
    <div className="flex flex-col gap-1">
      <div
        ref={box}
        className={cn(
          'relative [&_li]:rounded-md [&_li]:bg-accent [&_li]:px-2 [&_li]:py-0.5 [&_ul]:flex [&_ul]:list-none [&_ul]:flex-wrap [&_ul]:gap-1.5 [&_ul]:pl-0',
          !open && 'max-h-48 overflow-hidden',
          !open &&
            long &&
            'after:absolute after:inset-x-0 after:bottom-0 after:h-8 after:bg-linear-to-t after:from-card',
        )}
      >
        <Markdown text={text} streaming={false} />
      </div>
      {long && (
        <Button
          variant="ghost"
          size="sm"
          tone="muted"
          className="-ml-2 self-start"
          onClick={() => setOpen(!open)}
        >
          {open ? t('show-less', 'Show less') : t('show-more', 'Show more')}
        </Button>
      )}
    </div>
  );
};

export const WorkOutcome = ({ work, t }: { work: AssistantWork; t: WorkT }) => {
  const agent = useTeamAgent(work.agentId);

  if (work.hidden)
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <IconLock aria-hidden className="size-3.5" />
        {t('answer-hidden', 'Hidden: it used access your role doesn’t have')}
      </p>
    );

  return (
    <>
      {work.result && <Result key={work.result} text={work.result} t={t} />}
      {work.denied && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <IconLock aria-hidden className="size-3.5 flex-none" />
          {work.denied.lacking === 'agent'
            ? t('agent-lacks', 'Its access lacks')
            : t('member-lacks', 'Needs')}
          <span aria-hidden>·</span>
          <PermissionLabel action={work.denied.permission} t={t} />
        </p>
      )}
      {work.denied?.lacking === 'agent' && agent && (
        <Button
          variant="outline"
          className="self-start"
          nativeButton={false}
          render={<Link to={paths.aiTeam.tab(agent.id, 'access')} />}
        >
          <IconShieldCog />
          {t('open-access', 'Open its access')}
        </Button>
      )}
    </>
  );
};
