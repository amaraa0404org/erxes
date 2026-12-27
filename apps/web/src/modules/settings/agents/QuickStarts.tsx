import type { AutomationTrigger } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';
import { TriggerIcon } from '~/modules/automations/TemplatePicker';

/** What a new workflow starts with in its form. */
export interface WorkflowStart {
  name: string;
  trigger: AutomationTrigger;
  goal: string;
}

const QUICK_STARTS: (WorkflowStart & { key: string; when: string })[] = [
  {
    key: 'daily',
    name: 'Daily morning brief',
    when: 'Every day · 09:00',
    trigger: { kind: 'schedule', every: 'day', at: '09:00' },
    goal: 'Write this morning’s brief: what is due today, what is late and who owns it, and what waits for an answer. Most urgent first, ten lines at most.',
  },
  {
    key: 'weekly',
    name: 'Weekly Monday check',
    when: 'Every Mon · 09:00',
    trigger: { kind: 'schedule', every: 'week', at: '09:00', weekdays: [1] },
    goal: 'Look back at last week: new customers, work finished and work still open, each against the week before. End with the three things to do first this week.',
  },
  {
    key: 'customer',
    name: 'On new customer',
    when: 'When customer created',
    trigger: { kind: 'event', event: 'core.customer.created' },
    goal: 'Look at the new customer and list what is missing from their record. Draft a short welcome message, and name who should follow up.',
  },
];

/** Routines to start from: each opens the form of a new workflow, filled in. */
export const QuickStarts = ({ onPick }: { onPick: (start: WorkflowStart) => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.workflows' });

  return (
    <ul
      className="grid gap-3 sm:grid-cols-3"
      aria-label={t('start-heading', 'Start with a routine')}
    >
      {QUICK_STARTS.map(({ key, name, when, trigger, goal }) => {
        const label = t(`quick.${key}`, name);

        return (
          <li key={key}>
            <button
              type="button"
              onClick={() => onPick({ name: label, trigger, goal: t(`quick-goal.${key}`, goal) })}
              className="flex size-full flex-col items-start gap-4 rounded-xl border bg-background p-4 text-left shadow-xs transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:shadow-focus"
            >
              <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary-text">
                <TriggerIcon kind={trigger.kind} className="size-5" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold">{label}</span>
                <span className="text-xs text-muted-foreground">
                  {t(`quick-when.${key}`, when)}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
