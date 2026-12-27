import type { AgentSettings } from '@erxes/core-contract';
import { Form, Input, Label, Textarea } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

const Missing = ({ id, children }: { id: string; children: ReactNode }) => (
  <p id={id} role="alert" className="text-xs text-destructive-text">
    {children}
  </p>
);

interface FieldProps {
  value: string;
  /** Whether to say that it must not be blank. */
  missing: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
}

export const NameField = ({ value, missing, placeholder, onChange }: FieldProps) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const id = useId();

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('its-name', 'Its name')}</Label>
      <Input
        id={id}
        value={value}
        maxLength={100}
        placeholder={placeholder}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? `${id}-missing` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {missing && <Missing id={`${id}-missing`}>{t('name-missing', 'Give it a name')}</Missing>}
    </div>
  );
};

/** Its job, written as a member would brief a new colleague. */
export const JobField = ({
  value,
  missing,
  placeholder,
  rows = 8,
  onChange,
}: FieldProps & { rows?: number }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const id = useId();

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('its-job', 'What it does')}</Label>
      <Textarea
        id={id}
        value={value}
        maxLength={12_000}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? `${id}-missing` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {missing && <Missing id={`${id}-missing`}>{t('job-missing', 'Write what it does')}</Missing>}
    </div>
  );
};

/** Its name and its job, each saying so while it is blank. */
export const BriefFields = ({
  draft,
  face,
  onChange,
}: {
  draft: AgentSettings;
  face: ReactNode;
  onChange: (draft: AgentSettings) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { name, instructions, inTeam } = draft;

  return (
    <Form.Section title={t('brief-title', 'Brief it')} action={face}>
      <NameField
        value={name}
        missing={!name.trim()}
        placeholder={
          inTeam
            ? t('name-placeholder-team', 'Accountant')
            : t('name-placeholder', 'Shop assistant')
        }
        onChange={(next) => onChange({ ...draft, name: next })}
      />
      <JobField
        value={instructions}
        missing={!instructions.trim()}
        placeholder={
          inTeam
            ? t(
                'instructions-placeholder-team',
                'Each morning, check unpaid invoices and remind the owner of each one.',
              )
            : t(
                'instructions-placeholder',
                'Answer questions about our products in short messages. Never invent prices.',
              )
        }
        onChange={(next) => onChange({ ...draft, instructions: next })}
      />
    </Form.Section>
  );
};
