import type { PersonalIdentity } from '@erxes/core-contract';
import { workspaceOrgId } from '@erxes/core-contract/client';
import { IconArrowUp, IconBuilding, IconCpu, IconSparkles } from '@tabler/icons-react';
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
import { modelNameOf, usePayingWorkspace } from './personalModel';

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
          <h3 id={heading} className="text-sm font-medium">
            {t('addContext')}
          </h3>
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

/** What answers: Erxes AI, or the model at the person's own provider, which Integrations changes. */
const ModelChip = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const paying = usePayingWorkspace(person);

  if (paying) {
    return (
      <Badge variant="muted" className="min-w-0">
        <IconSparkles />
        <span className="truncate">
          {workspaceOrgId ? modelNameOf(person) : `${modelNameOf(person)} · ${paying.name}`}
        </span>
      </Badge>
    );
  }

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
        <span className="truncate">{person.assistantModel ?? t('connectModel')}</span>
      </PersonalPageLink>
    </IconTip>
  );
};

/** Removable badges for workspaces currently attached to the next message, plus a lookup hint. */
const SelectedContextBar = ({
  person,
  context,
  needsLookup,
  onContext,
}: {
  person: PersonalIdentity;
  context: ChatContext;
  needsLookup: boolean;
  onContext: (next: ChatContext) => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5 text-xs">
      {context.selected.map((orgId) => {
        const name = person.organizations.find((item) => item.orgId === orgId)?.name;

        if (!name) return null;

        return (
          <Badge
            key={orgId}
            variant="secondary"
            onClose={() =>
              onContext({
                ...context,
                selected: context.selected.filter((item) => item !== orgId),
              })
            }
          >
            <IconBuilding />
            <span className="max-w-32 truncate">{name}</span>
          </Badge>
        );
      })}
      {needsLookup && <span className="text-warning-text">{t('contextSearchHint')}</span>}
    </div>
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
  const needsLookup = context.selected.length > 0 && !context.lookup.trim();

  const ready = Boolean(modelNameOf(person)) && !sending && Boolean(message.trim()) && !needsLookup;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (ready) onSend();
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border border-border/80 bg-background shadow-xs transition-shadow has-[textarea:focus-visible]:border-primary/50 has-[textarea:focus-visible]:shadow-focus"
    >
      {context.selected.length > 0 && (
        <SelectedContextBar
          person={person}
          context={context}
          needsLookup={needsLookup}
          onContext={onContext}
        />
      )}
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
      <div className="flex items-center gap-1 px-2 pb-2">
        {person.organizations.length > 0 && (
          <ContextPicker person={person} context={context} onChange={onContext} />
        )}
        <ModelChip person={person} />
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
