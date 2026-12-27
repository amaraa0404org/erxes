import { IconPlus, IconX } from '@tabler/icons-react';
import { Button, IconTip, Label, Textarea } from 'erxes-ui';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionCards } from '~/components/OptionCards';
import type { useHireForm } from './useHireForm';

const RULE_MAX = 2000;

/** One of a few, side by side. */
const Pills = ({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}) => (
  <section className="space-y-2">
    <h2 className="text-sm font-medium">{label}</h2>
    <OptionCards
      look="chip"
      label={label}
      options={options.map((option) => ({ key: option.key, label: option.label }))}
      selected={[value]}
      onPick={onChange}
    />
  </section>
);

/** A rule of the member's own, folded away until they ask for it. Closing it drops the rule. */
const OwnRule = ({ value, onChange }: { value: string; onChange: (rule: string) => void }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const [open, setOpen] = useState(value !== '');
  const box = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const remove = t('remove-rule', 'Remove rule');

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);

  if (!open)
    return (
      <Button
        type="button"
        variant="ghost"
        tone="muted"
        className="-ml-2 self-start"
        onClick={() => setOpen(true)}
      >
        <IconPlus />
        {t('add-rule', 'Add custom rule')}
      </Button>
    );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{t('custom-rule', 'Custom rule')}</Label>
        <IconTip label={remove}>
          <Button
            type="button"
            variant="ghost"
            tone="muted"
            size="icon"
            aria-label={remove}
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
          >
            <IconX />
          </Button>
        </IconTip>
      </div>
      <Textarea
        ref={box}
        id={id}
        rows={3}
        maxLength={RULE_MAX}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
};

/** What a role does and how it acts, all of it picked. */
export const HireChoices = ({ form }: { form: ReturnType<typeof useHireForm> }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const duties = t('duties', 'Duties');

  return (
    <>
      <section className="@container space-y-2">
        <h2 className="text-sm font-medium">{duties}</h2>
        <OptionCards
          multiple
          label={duties}
          options={form.preset.duties.map(({ key, label }) => ({ key, label }))}
          selected={form.duties}
          onPick={form.toggleDuty}
        />
        {!form.instructions && (
          <p role="alert" className="text-xs text-destructive-text">
            {t('duty-missing', 'Pick at least one')}
          </p>
        )}
      </section>
      <Pills
        label={t('style', 'Style')}
        options={form.styles}
        value={form.style}
        onChange={form.setStyle}
      />
      <Pills
        label={t('approval', 'Approval')}
        options={form.approvals}
        value={form.approval}
        onChange={form.setApproval}
      />
      <OwnRule value={form.ownRule} onChange={form.setOwnRule} />
    </>
  );
};
