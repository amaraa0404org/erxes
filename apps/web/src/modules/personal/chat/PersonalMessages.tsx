import type { PersonalConversation, PersonalIdentity } from '@erxes/core-contract';
import { IconBuilding, IconPlug } from '@tabler/icons-react';
import { Badge, buttonVariants, cn } from 'erxes-ui';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { BloubAvatar } from '~/modules/assistant/AssistantAvatar';
import { CopyButton } from '~/modules/assistant/CopyButton';
import { Markdown } from '~/modules/assistant/Markdown';
import { PersonalPageLink } from '../personalLinks';

/** The person's assistant, drawn the way they chose on Profile. */
export const PersonalAvatar = ({ person, size }: { person: PersonalIdentity; size: number }) => (
  <Suspense
    fallback={
      <span
        aria-hidden
        className="inline-block size-(--avatar-size) shrink-0"
        style={{ '--avatar-size': `${size}px` }}
      />
    }
  >
    <BloubAvatar
      size={size}
      appearance={{
        body: person.assistantBody,
        color: person.assistantColor,
        expression: person.assistantExpression,
      }}
    />
  </Suspense>
);

/** A new chat: the assistant, what it can help with, and a prompt to connect a model when none is set. */
const Welcome = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <div className="m-auto flex max-w-sm flex-col items-center gap-3 px-5 py-12 text-center">
      <div className="flex size-20 items-center justify-center rounded-2xl border border-border/70 bg-sidebar/70 shadow-xs">
        <PersonalAvatar person={person} size={56} />
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight">{t('chatWelcome')}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{t('assistantHelp')}</p>
      </div>
      {!person.assistantModel && (
        <PersonalPageLink
          to={paths.personal.integrations}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'mt-1')}
        >
          <IconPlug />
          {t('connectModel')}
        </PersonalPageLink>
      )}
    </div>
  );
};

/** The workspaces whose records the conversation was given. */
const SharedWorkspaces = ({ names }: { names: string[] }) => {
  const { t } = useTranslation('personal');

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
      <span>{t('sharedFrom')}</span>
      {names.map((name) => (
        <Badge key={name} variant="secondary">
          <IconBuilding />
          {name}
        </Badge>
      ))}
    </div>
  );
};

type Turn = PersonalConversation['messages'][number];

/** One turn: the person's bubble on the right, the assistant's Markdown reply beside its avatar. */
const TurnRow = ({
  person,
  turn,
  last,
}: {
  person: PersonalIdentity;
  turn: Turn;
  last: boolean;
}) => {
  if (turn.role === 'user') {
    return (
      <li className="group flex min-w-0 items-center justify-end gap-1.5">
        <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <CopyButton text={turn.text} />
        </div>
        <p className="max-w-5/6 rounded-2xl rounded-br-sm border border-border/50 bg-muted/80 px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
          {turn.text}
        </p>
      </li>
    );
  }

  return (
    <li className="group/turn flex min-w-0 items-start gap-2.5">
      <div className="mt-0.5 shrink-0">
        <PersonalAvatar person={person} size={24} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Markdown text={turn.text} streaming={false} />
        <div
          className={cn(
            '-ml-1.5 flex text-muted-foreground transition-opacity',
            !last && 'opacity-0 group-focus-within/turn:opacity-100 group-hover/turn:opacity-100',
          )}
        >
          <CopyButton text={turn.text} />
        </div>
      </div>
    </li>
  );
};

/** The conversation, with the message being sent and a sign the reply is coming. */
export const PersonalMessages = ({
  person,
  data,
  sending,
}: {
  person: PersonalIdentity;
  data?: PersonalConversation;
  sending: string | null;
}) => {
  const { t } = useTranslation('personal');

  if (!data?.messages.length && sending === null) return <Welcome person={person} />;

  const sharedNames =
    data?.organizations.flatMap(
      (orgId) => person.organizations.find((item) => item.orgId === orgId)?.name ?? [],
    ) ?? [];

  const messages = data?.messages ?? [];

  return (
    <ol className="flex min-w-0 flex-col gap-5 px-4 pt-4 pb-6" aria-live="polite">
      {sharedNames.length > 0 && (
        <li>
          <SharedWorkspaces names={sharedNames} />
        </li>
      )}
      {messages.map((turn, index) => (
        <TurnRow
          key={turn.role + String(index)}
          person={person}
          turn={turn}
          last={sending === null && index === messages.length - 1}
        />
      ))}
      {sending !== null && (
        <>
          <TurnRow person={person} turn={{ role: 'user', text: sending }} last={false} />
          <li className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <PersonalAvatar person={person} size={24} />
            <span className="shimmer-text font-medium">{t('thinking')}</span>
          </li>
        </>
      )}
    </ol>
  );
};
