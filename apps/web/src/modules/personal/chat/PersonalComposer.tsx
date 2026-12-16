import type { PersonalIdentity } from '@erxes/core-contract';
import { IconArrowUp, IconBuilding, IconCpu } from '@tabler/icons-react';
import {
  Badge,
  Button,
  buttonVariants,
  cn,
  IconTip,
  Input,
  Popover,
  Spinner,
  Textarea,
  ToggleGroup,
} from 'erxes-ui';
import { type SubmitEvent, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { PersonalPageLink } from '../personalLinks';

/** What the next message is given besides its text: workspaces and a record search in them. */
export interface ChatContext {
  selected: string[];
  lookup: string;
}

/** Picks the workspaces whose matching records go with the message, and the search for them. */
const ContextPicker = ({
  person,
  context,
  onChange,
}: {
  person: PersonalIdentity;
  context: ChatContext;
  onChange: (next: ChatContext) => void;
}) => {
  const { t } = useTranslation('personal');
  const heading = useId();
  const count = context.selected.length;

  return (
    <Popover>
      <Popover.Trigger render={<Button type="button" variant="ghost" size="sm" tone="muted" />}>
        <IconBuilding />
        <span className="max-sm:sr-only">{t('context')}</span>
        {count > 0 && <Badge variant="secondary">{count}</Badge>}
      </Popover.Trigger>
      <Popover.Content align="start" className="w-80">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <h3 id={heading} className="text-sm font-medium">
              {t('addContext')}
            </h3>
            <p className="text-xs text-muted-foreground">{t('shareHelp')}</p>
          </div>
          <ToggleGroup
            multiple
            aria-labelledby={heading}
            variant="chip"
            className="flex-wrap justify-start"
            value={context.selected}
            onValueChange={(selected) => onChange({ ...context, selected })}
          >
            {person.organizations.map(({ orgId, name }) => (
              <ToggleGroup.Item key={orgId} value={orgId}>
                {name}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup>
          <Input
            value={context.lookup}
            aria-label={t('search')}
            placeholder={t('search')}
            disabled={!count}
            onChange={(event) => onChange({ ...context, lookup: event.target.value })}
          />
        </div>
      </Popover.Content>
    </Popover>
  );
};

/** The model the person's own provider answers with; opens Integrations to pick one. */
const ModelChip = ({ model }: { model: string | null }) => {
  const { t } = useTranslation('personal');

  return (
    <IconTip label={t('changeModel')}>
      <PersonalPageLink
        to={paths.personal.integrations}
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm', tone: 'muted' }),
          'max-w-48 min-w-0',
        )}
      >
        <IconCpu />
        <span className="truncate">{model ?? t('connectModel')}</span>
      </PersonalPageLink>
    </IconTip>
  );
};

/**
 * The message box: Enter sends, Shift+Enter starts a new line. Below it the workspaces shared
 * with the message, the model and Send.
 */
export const PersonalComposer = ({
  person,
  message,
  onMessage,
  context,
  onContext,
  sending,
  onSend,
}: {
  person: PersonalIdentity;
  message: string;
  onMessage: (text: string) => void;
  context: ChatContext;
  onContext: (next: ChatContext) => void;
  sending: boolean;
  onSend: () => void;
}) => {
  const { t } = useTranslation('personal');

  const ready =
    Boolean(person.assistantModel) &&
    !sending &&
    Boolean(message.trim()) &&
    (!context.selected.length || Boolean(context.lookup.trim()));

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (ready) onSend();
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border bg-background shadow-xs has-[textarea:focus-visible]:shadow-focus"
    >
      <Textarea
        aria-label={t('ask')}
        placeholder={t('ask')}
        value={message}
        rows={2}
        variant="ghost"
        className="max-h-48 min-h-14 resize-none"
        onChange={(event) => onMessage(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;

          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <div className="flex items-center gap-1 p-1.5">
        {person.organizations.length > 0 && (
          <ContextPicker person={person} context={context} onChange={onContext} />
        )}
        <ModelChip model={person.assistantModel} />
        <IconTip label={t('sendHint')}>
          <Button
            type="submit"
            size="round"
            className="ml-auto"
            aria-label={t('send')}
            disabled={!ready}
          >
            {sending ? <Spinner size="sm" /> : <IconArrowUp />}
          </Button>
        </IconTip>
      </div>
    </form>
  );
};
