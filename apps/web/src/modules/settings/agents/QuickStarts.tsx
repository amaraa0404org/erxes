import { useTranslation } from 'react-i18next';
import { TriggerIcon } from '~/modules/automations/TemplatePicker';
import { useWorkflowTasks, type WorkflowTask } from './workflowTasks';

/** The tasks shown first, and when each runs. */
const FIRST: Partial<Record<string, string>> = {
  morning: 'Every day · 09:00',
  weekly: 'Every Mon · 09:00',
  welcome: 'When customer created',
};

/** Routines to start from: each opens the form of a new workflow with its task picked. */
export const QuickStarts = ({ onPick }: { onPick: (task: WorkflowTask) => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.workflows' });
  const tasks = useWorkflowTasks();

  return (
    <ul
      className="grid gap-3 sm:grid-cols-3"
      aria-label={t('start-heading', 'Start with a routine')}
    >
      {tasks.map((task) => {
        const when = FIRST[task.key];

        return (
          when && (
            <li key={task.key}>
              <button
                type="button"
                onClick={() => onPick(task)}
                className="flex size-full flex-col items-start gap-4 rounded-xl border bg-background p-4 text-left shadow-xs transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:shadow-focus"
              >
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary-text">
                  <TriggerIcon kind={task.trigger.kind} className="size-5" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold">{task.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(`quick-when.${task.key}`, when)}
                  </span>
                </span>
              </button>
            </li>
          )
        );
      })}
    </ul>
  );
};
