import type { Automation, AutomationTrigger } from '@erxes/core-contract';
import { useToast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TeamAgent } from '~/modules/assistant/chatAgent';
import { aiStepOf } from '~/modules/automations/aiWorkflows';
import type { Catalog } from '~/modules/automations/automationQueries';
import { useSaveWorkflow, workflowDefinition } from './useSaveWorkflow';
import { useWorkflowTasks, type WorkflowTask } from './workflowTasks';

export const NAME_MAX = 120;

/** Nothing of its own to say: the employee follows its brief. */
export const BRIEF = 'brief';

/** The member's own words. */
export const CUSTOM = 'custom';

const CADENCES = {
  minute: 'Every few minutes',
  hour: 'Hourly',
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
} as const;

export interface WorkflowFormProps {
  agent: TeamAgent;
  /** The workflow to change; null makes a new one. */
  workflow: Automation | null;
  /** The task a new one starts with; null starts it on the employee's brief. */
  start: WorkflowTask | null;
  events: Catalog['triggers'];
  onDone: () => void;
}

/** What a workflow without a task of its own is called: "Sara · Daily". */
const useDefaultName = (
  agentName: string,
  trigger: AutomationTrigger,
  events: Catalog['triggers'],
) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.workflows' });

  const about = () => {
    if (trigger.kind === 'schedule') return t(`cadence.${trigger.every}`, CADENCES[trigger.every]);

    if (trigger.kind === 'event')
      return events.find(({ type }) => type === trigger.event)?.label ?? t('start.event', 'Event');

    return t('cadence.manual', 'On demand');
  };

  return `${agentName} · ${about()}`.slice(0, NAME_MAX);
};

/** When it runs and what it does. A task brings its usual time until the member sets one. */
const useTaskAndTrigger = (goal: string, saved: Automation | null, start: WorkflowTask | null) => {
  const tasks = useWorkflowTasks();

  const [trigger, setTrigger] = useState<AutomationTrigger>(
    saved?.definition.trigger ?? start?.trigger ?? { kind: 'schedule', every: 'day', at: '09:00' },
  );

  const [timed, setTimed] = useState(saved !== null);

  const [choice, setChoice] = useState(() => {
    if (!goal) return BRIEF;

    return (
      tasks.find((task) => task.goal === goal && task.trigger.kind === trigger.kind)?.key ?? CUSTOM
    );
  });

  const [words, setWords] = useState(choice === CUSTOM ? goal : '');

  const offered = tasks.filter((task) => task.trigger.kind === trigger.kind);
  const task = offered.find(({ key }) => key === choice);
  // A task of another kind of start isn't offered here.
  const picked = task || choice === CUSTOM ? choice : BRIEF;

  const pick = (key: string) => {
    const next = offered.find((each) => each.key === key);

    // Their own words start from the task they had.
    if (key === CUSTOM && !words.trim()) setWords(task?.goal ?? '');

    if (next && !timed) setTrigger(next.trigger);

    setChoice(key);
  };

  const changeTrigger = (next: AutomationTrigger) => {
    if (next.kind === trigger.kind) {
      setTimed(true);
      setTrigger(next);

      return;
    }

    const usual = tasks.find(({ key }) => key === choice)?.trigger;

    setTimed(saved !== null);
    setTrigger(!saved && usual?.kind === next.kind ? usual : next);
  };

  return {
    trigger,
    changeTrigger,
    offered,
    task,
    picked,
    pick,
    words,
    setWords,
    goal: picked === CUSTOM ? words.trim() : (task?.goal ?? ''),
  };
};

export const useWorkflowForm = ({ agent, workflow, start, events, onDone }: WorkflowFormProps) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.workflows' });
  const { toast } = useToast();
  const save = useSaveWorkflow(workflow);
  const step = workflow ? aiStepOf(workflow) : undefined;
  const work = useTaskAndTrigger(step?.goal ?? start?.goal ?? '', workflow, start);
  const [name, setName] = useState(workflow?.name ?? '');
  const { trigger, goal, task, picked } = work;
  const unnamed = useDefaultName(agent.name, trigger, events);
  const title = name.trim() || (task?.label ?? unnamed);

  const submit = (on: boolean) => {
    const definition =
      workflow && step
        ? { ...workflow.definition, trigger, steps: [{ ...step, goal }] }
        : workflowDefinition(trigger, agent.userId, goal);

    save.mutate(
      { name: title, definition, on },
      {
        onSuccess: (saved) => {
          toast({
            title:
              saved.status === 'active'
                ? t('turned-on', '{{name}} is on', { name: title })
                : t('saved', 'Saved'),
          });
          onDone();
        },
      },
    );
  };

  return {
    ...work,
    name,
    setName,
    title,
    save,
    submit,
    /** Whether there is something to save: their own words can't be blank. */
    ready: picked !== CUSTOM || goal !== '',
  };
};
