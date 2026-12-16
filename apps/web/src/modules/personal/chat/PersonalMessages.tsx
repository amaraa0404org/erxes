import type { PersonalConversation, PersonalIdentity } from '@erxes/core-contract';
import { IconBuilding } from '@tabler/icons-react';
import { Badge, cn } from 'erxes-ui';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { BloubAvatar } from '~/modules/assistant/AssistantAvatar';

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

/** A new chat: the assistant and what it can help with. */
const Welcome = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');

  return (
    <div className="m-auto flex max-w-sm flex-col items-center gap-3 px-4 py-10 text-center">
      <PersonalAvatar person={person} size={64} />
      <h2 className="text-base font-semibold">{t('chatWelcome')}</h2>
      <p className="text-sm text-muted-foreground">{t('assistantHelp')}</p>
    </div>
  );
};

/** The workspaces whose records the conversation was given. */
const SharedWorkspaces = ({
  person,
  organizations,
}: {
  person: PersonalIdentity;
  organizations: string[];
}) => {
  const { t } = useTranslation('personal');

  const names = organizations.flatMap(
    (orgId) => person.organizations.find((item) => item.orgId === orgId)?.name ?? [],
  );

  if (!names.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {t('sharedFrom')}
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

/** One turn: the person's on the right, the assistant's beside its avatar. */
const TurnRow = ({ person, turn }: { person: PersonalIdentity; turn: Turn }) => (
  <li className={cn('flex gap-2', turn.role === 'user' && 'justify-end')}>
    {turn.role !== 'user' && <PersonalAvatar person={person} size={24} />}
    <p
      className={cn(
        'max-w-4/5 text-sm whitespace-pre-wrap wrap-anywhere',
        turn.role === 'user' ? 'rounded-2xl rounded-br-sm bg-muted px-3 py-2' : 'pt-0.5',
      )}
    >
      {turn.text}
    </p>
  </li>
);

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

  return (
    <ol className="flex flex-col gap-4 p-4" aria-live="polite">
      {data && (
        <li>
          <SharedWorkspaces person={person} organizations={data.organizations} />
        </li>
      )}
      {data?.messages.map((turn, index) => (
        <TurnRow key={turn.role + String(index)} person={person} turn={turn} />
      ))}
      {sending !== null && (
        <>
          <TurnRow person={person} turn={{ role: 'user', text: sending }} />
          <li className="flex items-center gap-2 text-sm text-muted-foreground">
            <PersonalAvatar person={person} size={24} />
            <span className="animate-pulse">{t('thinking')}</span>
          </li>
        </>
      )}
    </ol>
  );
};
