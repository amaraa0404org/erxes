import type { AutomationTrigger } from '@erxes/core-contract';
import { isAppEvent } from '@erxes/core-contract/values';
import { IconBolt, IconClock, IconPlayerPlay } from '@tabler/icons-react';
import { Button, Sheet, Spinner, ToggleGroup } from 'erxes-ui';
import type { SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Catalog } from '~/modules/automations/automationQueries';
import { CatalogPicker } from '~/modules/automations/builder/CatalogPicker';
import { ScheduleTriggerSettings } from '~/modules/automations/builder/ScheduleTriggerSettings';
import { workflowProblems } from './useSaveWorkflow';
import { useWorkflowForm, type WorkflowFormProps } from './useWorkflowForm';
import { TaskPicker, WorkflowName } from './WorkflowTaskFields';

const useWorkflowsText = () => useTranslation('settings', { keyPrefix: 'agents.workflows' }).t;

/** The ways to start one here; the full editor has the rest (a date, a webhook, an app). */
const STARTS = [
  {
    kind: 'schedule',
    label: 'Schedule',
    icon: IconClock,
    trigger: { kind: 'schedule', every: 'day', at: '09:00' },
  },
  {
    kind: 'event',
    label: 'Event',
    icon: IconBolt,
    trigger: { kind: 'event', event: 'core.customer.created' },
  },
  { kind: 'manual', label: 'Manual', icon: IconPlayerPlay, trigger: { kind: 'manual' } },
] as const satisfies {
  kind: AutomationTrigger['kind'];
  label: string;
  icon: typeof IconClock;
  trigger: AutomationTrigger;
}[];

const StartPicker = ({
  trigger,
  original,
  onChange,
}: {
  trigger: AutomationTrigger;
  original: AutomationTrigger | undefined;
  onChange: (trigger: AutomationTrigger) => void;
}) => {
  const t = useWorkflowsText();

  return (
    <ToggleGroup
      variant="outline"
      size="lg"
      className="w-full"
      aria-label={t('when', 'When')}
      value={[trigger.kind]}
      onValueChange={([next]) => {
        const picked = STARTS.find(({ kind }) => kind === next);

        // Back to the kind it was saved with: its own settings, not a new start.
        if (picked) onChange(original?.kind === picked.kind ? original : picked.trigger);
      }}
    >
      {STARTS.map(({ kind, label, icon: StartIcon }) => (
        <ToggleGroup.Item key={kind} value={kind} className="min-w-0 flex-1">
          <StartIcon aria-hidden />
          <span className="truncate">{t(`start.${kind}`, label)}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup>
  );
};

const When = ({
  trigger,
  original,
  events,
  onChange,
}: {
  trigger: AutomationTrigger;
  original: AutomationTrigger | undefined;
  events: Catalog['triggers'];
  onChange: (trigger: AutomationTrigger) => void;
}) => {
  const t = useWorkflowsText();

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1.5 text-sm font-medium">{t('when', 'When')}</legend>
      <StartPicker trigger={trigger} original={original} onChange={onChange} />
      {trigger.kind === 'schedule' && (
        <ScheduleTriggerSettings trigger={trigger} onChange={onChange} />
      )}
      {trigger.kind === 'event' && (
        <CatalogPicker
          kind="event"
          items={events}
          value={trigger.event}
          // Conditions read the event they were written for.
          onChange={(event) =>
            onChange(event === trigger.event ? trigger : { kind: 'event', event })
          }
        />
      )}
    </fieldset>
  );
};

const Problems = ({ error }: { error: Error }) => (
  <ul
    role="alert"
    className="space-y-1 rounded-lg bg-destructive/10 p-3 text-sm text-destructive-text"
  >
    {workflowProblems(error).map((problem) => (
      <li key={problem}>{problem}</li>
    ))}
  </ul>
);

const WorkflowForm = (props: WorkflowFormProps) => {
  const { workflow, events } = props;
  const t = useWorkflowsText();
  const form = useWorkflowForm(props);
  const { save, submit } = form;
  const active = workflow?.status === 'active';
  const disabled = save.isPending || !form.ready;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        submit(true);
      }}
    >
      <Sheet.Content>
        <div className="flex flex-col gap-6">
          <WorkflowName form={form} />
          <When
            trigger={form.trigger}
            original={workflow?.definition.trigger}
            events={events.filter(({ type }) => !isAppEvent(type))}
            onChange={form.changeTrigger}
          />
          <TaskPicker form={form} />
          {save.error && <Problems error={save.error} />}
        </div>
      </Sheet.Content>
      <Sheet.Footer className="justify-end">
        {!active && (
          <Button type="button" variant="outline" disabled={disabled} onClick={() => submit(false)}>
            {workflow ? t('save', 'Save') : t('save-draft', 'Save as draft')}
          </Button>
        )}
        <Button type="submit" disabled={disabled}>
          {save.isPending && <Spinner size="sm" />}
          {active ? t('save', 'Save') : t('save-on', 'Save & turn on')}
        </Button>
      </Sheet.Footer>
    </form>
  );
};

/** Makes or changes one of an AI employee's workflows beside its page. */
export const WorkflowSheet = ({
  open,
  onOpenChange,
  ...form
}: Omit<WorkflowFormProps, 'onDone'> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const t = useWorkflowsText();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>
            {form.workflow ? t('edit-title', 'Edit workflow') : t('new', 'New workflow')}
          </Sheet.Title>
          <Sheet.Close />
        </Sheet.Header>
        <WorkflowForm {...form} onDone={() => onOpenChange(false)} />
      </Sheet.View>
    </Sheet>
  );
};
