import { IconPencil } from '@tabler/icons-react';
import { Button, IconTip, Input, Textarea } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionCards } from '~/components/OptionCards';
import { BRIEF, CUSTOM, NAME_MAX, type useWorkflowForm } from './useWorkflowForm';

type Form = ReturnType<typeof useWorkflowForm>;

const useWorkflowsText = () => useTranslation('settings', { keyPrefix: 'agents.workflows' }).t;

const NameInput = ({ form, onDone }: { form: Form; onDone: () => void }) => {
  const t = useWorkflowsText();
  // Starts from the name it goes by; that one stays its task's until they change it.
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef(form.name);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => box.current?.select(), []);

  return (
    <Input
      ref={box}
      aria-label={t('name', 'Name')}
      value={draft ?? form.title}
      maxLength={NAME_MAX}
      placeholder={form.title}
      className="h-8"
      onChange={(event) => {
        setDraft(event.target.value);
        form.setName(event.target.value);
      }}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;

        if (event.key !== 'Enter' && event.key !== 'Escape') return;

        // Neither saves the workflow nor closes its sheet.
        event.preventDefault();
        event.stopPropagation();

        if (event.key === 'Escape') form.setName(before.current);

        onDone();
      }}
    />
  );
};

/** What the workflow is called: named by its task, until the member renames it. */
export const WorkflowName = ({ form }: { form: Form }) => {
  const t = useWorkflowsText();
  const [renaming, setRenaming] = useState(false);
  const rename = t('rename', 'Rename');

  if (renaming) return <NameInput form={form} onDone={() => setRenaming(false)} />;

  return (
    <div className="flex h-8 items-center gap-1">
      <p className="min-w-0 truncate text-base font-semibold">{form.title}</p>
      <IconTip label={rename}>
        <Button
          type="button"
          variant="ghost"
          tone="muted"
          size="icon"
          className="shrink-0"
          aria-label={rename}
          onClick={() => setRenaming(true)}
        >
          <IconPencil />
        </Button>
      </IconTip>
    </div>
  );
};

/** What it does, picked from the tasks that fit how it starts; a box only for their own words. */
export const TaskPicker = ({ form }: { form: Form }) => {
  const t = useWorkflowsText();
  const label = t('task', 'Task');

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{label}</h3>
      <OptionCards
        look="chip"
        label={label}
        options={[
          ...form.offered.map((task) => ({ key: task.key, label: task.label })),
          { key: BRIEF, label: t('use-brief', "Use employee's brief") },
          { key: CUSTOM, label: t('custom', 'Custom') },
        ]}
        selected={[form.picked]}
        onPick={form.pick}
      />
      {form.picked === CUSTOM && (
        <Textarea
          rows={4}
          aria-label={t('custom-task', 'Custom task')}
          value={form.words}
          placeholder={t('task-placeholder', 'Each Friday, list the invoices nobody paid.')}
          onChange={(event) => form.setWords(event.target.value)}
        />
      )}
    </section>
  );
};
