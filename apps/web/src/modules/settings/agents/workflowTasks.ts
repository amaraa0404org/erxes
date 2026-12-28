import type { AutomationTrigger } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';

/** A task to pick: what it is called, when it usually runs and what the employee is told. */
export interface WorkflowTask {
  key: string;
  label: string;
  trigger: AutomationTrigger;
  goal: string;
}

const EVERY_MORNING = { kind: 'schedule', every: 'day', at: '09:00' } as const;
const NEW_CUSTOMER = { kind: 'event', event: 'core.customer.created' } as const;
const BY_HAND = { kind: 'manual' } as const;

const TASKS: WorkflowTask[] = [
  {
    key: 'morning',
    label: 'Morning brief',
    trigger: EVERY_MORNING,
    goal: 'Write this morning’s brief: what is due today, what is late and who owns it, and what waits for an answer. Most urgent first, ten lines at most.',
  },
  {
    key: 'weekly',
    label: 'Weekly review',
    trigger: { kind: 'schedule', every: 'week', at: '09:00', weekdays: [1] },
    goal: 'Look back at last week: new customers, work finished and work still open, each against the week before. End with the three things to do first this week.',
  },
  {
    key: 'overdue',
    label: 'Overdue check',
    trigger: EVERY_MORNING,
    goal: 'Find the work that is past its due date. List each with its owner and how late it is, and remind each owner politely, once.',
  },
  {
    key: 'welcome',
    label: 'Welcome & check fields',
    trigger: NEW_CUSTOMER,
    goal: 'Look at the record this is about and list what is missing from it. Draft a short welcome message, and name who should follow up.',
  },
  {
    key: 'assign',
    label: 'Summarize & assign',
    trigger: NEW_CUSTOMER,
    goal: 'Sum up the record this is about in three lines. Assign it to the teammate who fits best, and say why.',
  },
  {
    key: 'notify',
    label: 'Notify team',
    trigger: NEW_CUSTOMER,
    goal: 'Tell the team what happened: which record, what changed and who should act. Three lines at most.',
  },
  {
    key: 'customers',
    label: 'Customer summary',
    trigger: BY_HAND,
    goal: 'Sum up our customers: who is new this month, who went quiet and who waits for an answer. Name who to contact first.',
  },
  {
    key: 'pipeline',
    label: 'Pipeline check',
    trigger: BY_HAND,
    goal: 'Go through the open deals: what moved, what is stuck and the next step for each. Biggest first.',
  },
];

/** Every task to pick from, in the member's language. */
export const useWorkflowTasks = (): WorkflowTask[] => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.workflows.tasks' });

  return TASKS.map((task) => ({
    ...task,
    label: t(`${task.key}.label`, task.label),
    goal: t(`${task.key}.goal`, task.goal),
  }));
};
