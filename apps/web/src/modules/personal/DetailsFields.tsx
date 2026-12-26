import { IconAt, IconCircleCheck, IconClock } from '@tabler/icons-react';
import { Input, InputGroup, Label, Textarea, useFormat } from 'erxes-ui';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeZoneSelect } from '~/components/RegionSelect';
import { inZone } from '~/lib/timeZones';
import type { IdentityFormState } from './useIdentityForm';

/** Current time of day in `zone` formatted in the UI's language, or null when unset or invalid. */
const useLocalClock = (zone: string) => {
  const format = useFormat();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!zone) return undefined;

    const timer = window.setInterval(() => setNow(new Date()), 60_000);

    return () => window.clearInterval(timer);
  }, [zone]);

  if (!zone) return null;

  try {
    return format.time(inZone(now, zone));
  } catch {
    return null;
  }
};

/** A labelled field of the form; `aside` shows beside its label. */
const Field = ({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: ReactNode;
  children: (id: string) => ReactNode;
}) => {
  const id = useId();

  return (
    <div className="grid content-start gap-1.5">
      <div className="flex min-h-4 items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      {children(id)}
    </div>
  );
};

const UsernameField = ({ form }: { form: IdentityFormState }) => {
  const { t } = useTranslation('personal');
  const errorId = useId();
  const { error, free } = form.usernameCheck;

  return (
    <Field label={t('username')}>
      {(id) => (
        <>
          <InputGroup>
            <InputGroup.Addon>
              <IconAt aria-hidden />
            </InputGroup.Addon>
            <InputGroup.Input
              id={id}
              required
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={form.username}
              aria-invalid={Boolean(error)}
              aria-describedby={error && errorId}
              onChange={(event) => form.setUsername(event.target.value)}
            />
            {free && (
              <InputGroup.Addon align="end">
                <IconCircleCheck aria-label={t('usernameFree')} className="text-success" />
              </InputGroup.Addon>
            )}
          </InputGroup>
          {error && (
            <p id={errorId} className="text-xs text-destructive-text">
              {error}
            </p>
          )}
        </>
      )}
    </Field>
  );
};

/** Name, username, phone, time zone with the time there, and a short bio. */
export const DetailsFields = ({ form }: { form: IdentityFormState }) => {
  const { t } = useTranslation('personal');
  const clock = useLocalClock(form.zone);

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label={t('name')}>
        {(id) => (
          <Input
            id={id}
            required
            name="name"
            autoComplete="name"
            value={form.name}
            onChange={(event) => form.setName(event.target.value)}
          />
        )}
      </Field>
      <UsernameField form={form} />
      <Field label={t('phone')}>
        {(id) => (
          <Input
            id={id}
            type="tel"
            name="phone"
            autoComplete="tel"
            placeholder={t('phonePlaceholder')}
            value={form.phone}
            onChange={(event) => form.setPhone(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={t('timezone')}
        aside={
          clock && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              <IconClock aria-hidden className="size-3.5" />
              {clock}
            </span>
          )
        }
      >
        {(id) => <TimeZoneSelect id={id} value={form.zone} onChange={form.setZone} />}
      </Field>
      <div className="sm:col-span-2">
        <Field label={t('aboutMe')}>
          {(id) => (
            <Textarea
              id={id}
              name="bio"
              rows={3}
              value={form.bio}
              onChange={(event) => form.setBio(event.target.value)}
            />
          )}
        </Field>
      </div>
    </div>
  );
};
