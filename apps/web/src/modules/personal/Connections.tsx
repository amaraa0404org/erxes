import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconCheck, IconPlug, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input, Spinner, Textarea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { Resources, GoogleConnect } from './Resources';
import { Choices, useSave } from './Account';

const ConnectForm = ({ provider, onDone }: { provider: string; onDone: () => void }) => {
  const { t } = useTranslation('personal');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');

  const connect = useMutation(
    orpc.personal.connect.mutationOptions({ onSuccess: onDone, gcTime: 0 }),
  );

  return (
    <form
      className="grid gap-3 rounded-lg bg-muted/50 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ key: provider, secret, url: url || undefined });
      }}
    >
      {provider === 'mcp' && (
        <label className="grid gap-2 text-sm">
          {t('server')}
          <Input type="url" required value={url} onChange={(event) => setUrl(event.target.value)} />
        </label>
      )}
      <label className="grid gap-2 text-sm">
        {provider === 'mcp' ? t('bearer') : provider === 'github' ? t('token') : t('apiKey')}
        <Input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          required={provider !== 'mcp'}
        />
      </label>
      <ErrorLine error={connect.error} />
      <Button type="submit" disabled={connect.isPending}>
        {connect.isPending ? <Spinner /> : t('verify')}
      </Button>
    </form>
  );
};

const Model = ({ provider, model }: { provider: string; model: string }) => {
  const save = useSave();
  const { t } = useTranslation('personal');
  const [draft, setValue] = useState<string>();
  const value = draft ?? model;

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ assistantProvider: provider, assistantModel: value });
      }}
    >
      <label className="grid min-w-0 flex-1 gap-2 text-sm">
        {t('model')}
        <Input value={value} onChange={(event) => setValue(event.target.value)} required />
      </label>
      <Button type="submit" variant="outline" disabled={save.isPending}>
        {t('use')}
      </Button>
      <ErrorLine error={save.error} />
    </form>
  );
};

const Saved = ({
  rows,
  model,
  pending,
  remove,
}: {
  rows: { id: string; name: string }[];
  model: string | null;
  pending: boolean;
  remove: (id: string) => void;
}) => {
  const { t } = useTranslation('personal');

  return (
    <>
      {' '}
      {rows.map((row) => (
        <div key={row.id}>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {row.name} · {t('connected')}
            </span>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => remove(row.id)}>
              {t('disconnect')}
            </Button>
          </div>
          {!model && <Resources id={row.id} />}
        </div>
      ))}
    </>
  );
};

export const Connections = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const [active, setActive] = useState('');
  const client = useQueryClient();

  const refresh = () => {
    setActive('');
    void client.invalidateQueries({ queryKey: orpc.personal.key() });
  };

  const list = useQuery(orpc.personal.vault.queryOptions());
  const remove = useMutation(orpc.personal.disconnect.mutationOptions({ onSuccess: refresh }));

  if (list.isError) return <ErrorLine error={list.error} />;

  if (list.isPending) return <Spinner />;

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium">{person.email}</p>
      <ErrorLine error={remove.error} />
      {list.data.providers.some((row) => row.key === 'googlesheets') && <GoogleConnect />}
      <div className="divide-y rounded-xl border">
        {list.data.providers.map(({ key, name, model }) => {
          const rows = list.data.connections.filter((row) => row.key === key);
          const selected = person.assistantProvider === key;

          return (
            <section className="grid gap-3 p-4" key={key}>
              <div className="flex items-center gap-3">
                <IconPlug className="size-5 text-muted-foreground" />
                <h2 className="flex-1 text-sm font-medium">{name}</h2>
                {selected && (
                  <span className="flex items-center gap-1 text-xs text-primary-text">
                    <IconCheck className="size-4" />
                    {t('default')}
                  </span>
                )}
                {key !== 'googlesheets' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActive(active === key ? '' : key)}
                  >
                    {active === key
                      ? t('cancel')
                      : rows.length && model
                        ? t('replace')
                        : t('connect')}
                  </Button>
                )}
              </div>
              <Saved
                rows={rows}
                model={model}
                pending={remove.isPending}
                remove={(id) => remove.mutate({ id })}
              />
              {rows.length > 0 && model && (
                <Model
                  key={person.assistantModel}
                  provider={key}
                  model={selected ? (person.assistantModel ?? model) : model}
                />
              )}
              {active === key && <ConnectForm provider={key} onDone={refresh} />}
            </section>
          );
        })}
      </div>
    </div>
  );
};

export const Instructions = () => {
  const { t } = useTranslation('personal');
  const [kind, pick] = useState<'memory' | 'skill'>('memory');
  const [name, setName] = useState('');
  const [content, write] = useState('');
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: orpc.personal.notes.key() });
  const notes = useQuery(orpc.personal.notes.queryOptions());

  const add = useMutation(
    orpc.personal.remember.mutationOptions({
      onSuccess: () => {
        setName('');
        write('');
        void refresh();
      },
    }),
  );

  const remove = useMutation(orpc.personal.forget.mutationOptions({ onSuccess: refresh }));

  return (
    <div className="space-y-4">
      <form
        className="grid gap-4 rounded-xl border p-5 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate({ kind, name, content });
        }}
      >
        <Choices
          label={t('type')}
          current={kind}
          values={['memory', 'skill'] as const}
          onChange={pick}
        />
        <Input
          aria-label={t('title')}
          placeholder={t('title')}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Textarea
          aria-label={t('instructions')}
          placeholder={t('instructions')}
          required
          value={content}
          onChange={(event) => write(event.target.value)}
        />
        <Button type="submit" disabled={add.isPending}>
          {t('save')}
        </Button>
      </form>
      <ErrorLine error={notes.error ?? add.error ?? remove.error} />
      {notes.data?.map((row) => (
        <div key={row.id} className="flex items-start gap-3 rounded-xl border p-4 text-sm">
          <div className="min-w-0 flex-1 space-y-2 wrap-anywhere">
            <h2 className="font-medium">
              {row.name} · {t(row.kind)}
            </h2>
            <p className="whitespace-pre-wrap">{row.content}</p>
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('delete') + ' ' + row.name}
            onClick={() => remove.mutate({ id: row.id })}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
    </div>
  );
};
