import {
  type PersonalConversation,
  type PersonalIdentity,
  AssistantAvatarBody,
  AssistantAvatarColor,
  AssistantAvatarExpression,
} from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconPlus, IconSend, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient, skipToken } from '@tanstack/react-query';
import { Button, Input, Spinner, Textarea } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { BloubAvatar } from '~/modules/assistant/AssistantAvatar';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { Choices, useSave } from './Account';

type Props = { person: PersonalIdentity };

const Look = ({ person }: Props) => {
  const { t } = useTranslation('personal');
  const save = useSave();

  return (
    <details className="rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-medium">{t('look')}</summary>
      <div className="mt-4 grid gap-4">
        <Choices
          label={t('shape')}
          values={AssistantAvatarBody.options}
          current={person.assistantBody}
          onChange={(assistantBody) => save.mutate({ assistantBody })}
        />
        <Choices
          label={t('color')}
          values={AssistantAvatarColor.options}
          current={person.assistantColor}
          onChange={(assistantColor) => save.mutate({ assistantColor })}
        />
        <Choices
          label={t('expression')}
          values={AssistantAvatarExpression.options}
          current={person.assistantExpression}
          onChange={(assistantExpression) => save.mutate({ assistantExpression })}
        />
        <ErrorLine error={save.error} />
      </div>
    </details>
  );
};

const Messages = ({ person, data }: Props & { data?: PersonalConversation }) => {
  const { t } = useTranslation('personal');

  return (
    <>
      {' '}
      <div className="flex items-center gap-3">
        <Suspense fallback={<Spinner />}>
          <BloubAvatar
            size={44}
            appearance={{
              body: person.assistantBody,
              color: person.assistantColor,
              expression: person.assistantExpression,
            }}
          />
        </Suspense>
        <Link
          to={paths.personal.integrations}
          className="min-w-0 truncate text-sm font-medium text-primary-text hover:underline"
        >
          {person.assistantModel ?? t('connectModel')}
        </Link>
      </div>
      {data?.organizations.map((org) => (
        <span className="mr-2 text-xs text-muted-foreground" key={org}>
          {person.organizations.find((item) => item.orgId === org)?.name}
        </span>
      ))}
      {data?.messages.map((turn, index) => (
        <div
          className={
            turn.role === 'user' ? 'ml-auto w-fit max-w-full rounded-xl bg-muted p-3' : 'p-2'
          }
          key={turn.role + String(index)}
        >
          <p className="whitespace-pre-wrap text-sm wrap-anywhere">{turn.text}</p>
        </div>
      ))}
    </>
  );
};

const Sources = ({
  person,
  selected,
  select,
  lookup,
  search,
}: Props & {
  selected: string[];
  select: (v: string[]) => void;
  lookup: string;
  search: (v: string) => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <>
      {' '}
      {person.organizations.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t('addContext')} ({selected.length})
          </summary>
          <p className="my-3 text-xs text-muted-foreground">{t('shareHelp')}</p>
          <div className="mb-3 flex flex-wrap gap-2">
            {person.organizations.map(({ orgId, name }) => (
              <Button
                type="button"
                size="sm"
                key={orgId}
                aria-pressed={selected.includes(orgId)}
                variant={selected.includes(orgId) ? 'default' : 'outline'}
                onClick={() =>
                  select(
                    selected.includes(orgId)
                      ? selected.filter((v) => v !== orgId)
                      : [...selected, orgId],
                  )
                }
              >
                {name}
              </Button>
            ))}
          </div>
          <Input
            value={lookup}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(event) => search(event.target.value)}
          />
        </details>
      )}
    </>
  );
};

const useHistory = (id: string | null) =>
  useQuery(
    orpc.personal.history.queryOptions({
      input: id ? { id } : skipToken,
      retry: false,
      gcTime: 0,
      refetchInterval: 30000,
    }),
  );

const Conversation = ({
  person,
  id,
  open,
}: Props & { id: string | null; open: (id: string) => void }) => {
  const { t } = useTranslation('personal');

  const [message, write] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('ask') ?? '',
  );

  const [lookup, search] = useState('');
  const [selected, select] = useState<string[]>([]);
  const client = useQueryClient();

  const chat = useHistory(id);

  const send = useMutation(
    orpc.personal.send.mutationOptions({
      onSuccess: (row) => {
        client.setQueryData(orpc.personal.history.queryKey({ input: { id: row.id } }), row);
        void client.invalidateQueries({ queryKey: orpc.personal.threads.key() });
        write('');
        search('');
        select([]);
        open(row.id);
      },
    }),
  );

  if (chat.isError) return <ErrorLine error={chat.error} />;

  if (id && chat.isPending) return <Spinner />;

  return (
    <div className="space-y-4 rounded-xl border p-4">
      <Messages person={person} data={chat.data} />
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          send.mutate({
            message,
            threadId: id ?? undefined,
            revision: chat.data?.revision,
            organizationIds: selected,
            lookup,
          });
        }}
      >
        <Textarea
          required
          aria-label={t('ask')}
          placeholder={t('ask')}
          value={message}
          onChange={(event) => write(event.target.value)}
          disabled={send.isPending}
        />
        <Sources
          person={person}
          selected={selected}
          select={select}
          lookup={lookup}
          search={search}
        />
        <ErrorLine error={send.error} />
        <Button
          type="submit"
          disabled={
            !person.assistantModel ||
            send.isPending ||
            !message.trim() ||
            (selected.length > 0 && !lookup.trim())
          }
        >
          {send.isPending ? <Spinner /> : <IconSend />}
          {t('send')}
        </Button>
      </form>
    </div>
  );
};

export const Chat = ({ person }: Props) => {
  const { t } = useTranslation('personal');
  const [id, open] = useQueryState('thread');
  const client = useQueryClient();
  const threads = useQuery(orpc.personal.threads.queryOptions({ refetchInterval: 30000 }));

  const remove = useMutation(
    orpc.personal.remove.mutationOptions({
      onSuccess: () => {
        void open(null);
        void client.invalidateQueries({ queryKey: orpc.personal.threads.key() });
      },
    }),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void open(null)}>
          <IconPlus />
          {t('fresh')}
        </Button>
        {id && (
          <Button variant="ghost" onClick={() => remove.mutate({ id })}>
            <IconTrash />
            {t('delete')}
          </Button>
        )}
      </div>
      <Conversation key={id} id={id} open={(value) => void open(value)} person={person} />
      <Look person={person} />
      <ErrorLine error={threads.error ?? remove.error} />
      {threads.data?.length ? (
        <div className="grid gap-1">
          <h2 className="mb-2 text-sm font-medium">{t('recent')}</h2>
          {threads.data.map((row) => (
            <Button
              variant={id === row.id ? 'secondary' : 'ghost'}
              className="min-w-0 justify-start"
              onClick={() => void open(row.id)}
              key={row.id}
            >
              <span className="truncate">{row.title}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
};
