import { extensionFetch } from '@erxes/core-contract/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Dialog, Textarea, useFormat, useToast } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const MIN = 5;
const MAX = 1000;

const Appeal = z.object({ message: z.string(), at: z.number() });

const Answer = z.object({ appeal: Appeal.nullable() });

type Appeal = z.infer<typeof Appeal>;

const appealOf = async (response: Response) => {
  if (!response.ok) throw new Error(`The host answered ${response.status}`);

  return Answer.parse(await response.json()).appeal;
};

/** What the person wrote, or would now; `send` answers null when they wrote a moment ago. */
const AppealForm = ({
  sent,
  send,
  onSent,
}: {
  sent: Appeal | null;
  send: (message: string) => Promise<Appeal | null>;
  onSent: (appeal: Appeal) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'contact' });
  const { toast } = useToast();
  const format = useFormat();
  const [message, setMessage] = useState(sent?.message ?? '');
  const text = message.trim();
  const ready = text.length >= MIN && text !== sent?.message;

  const post = useMutation({
    mutationFn: send,
    onSuccess: (appeal) => {
      if (appeal) onSent(appeal);
      else toast({ variant: 'destructive', title: t('too-soon') });
    },
    onError: () => toast({ variant: 'destructive', title: t('failed') }),
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    if (ready) post.mutate(text);
  };

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-2">
        {sent && (
          <p className="text-xs text-muted-foreground tabular-nums">{format.dateTime(sent.at)}</p>
        )}
        <Textarea
          aria-label={t('message')}
          placeholder={t('placeholder')}
          minLength={MIN}
          maxLength={MAX}
          rows={5}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </div>
      <Dialog.Footer>
        <Dialog.Close render={<Button variant="ghost" />}>{t('cancel')}</Dialog.Close>
        <Button type="submit" disabled={!ready} pending={post.isPending}>
          {sent ? t('update') : t('send')}
        </Button>
      </Dialog.Footer>
    </form>
  );
};

/**
 * An owner's message to whoever runs the server about their closed or deleted workspace, taken by
 * the server's `extension`. `inWorkspace`: asked from the workspace's own page; a deleted one can't
 * be named, so the person asks as themselves.
 */
export const ContactHostButton = ({
  extension,
  orgId,
  name,
  inWorkspace = false,
}: {
  extension: string;
  orgId: string;
  name: string;
  inWorkspace?: boolean;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'contact' });
  const [open, setOpen] = useState(false);
  const [fetch] = useState(() => extensionFetch(extension, inWorkspace ? undefined : null));
  const queryClient = useQueryClient();
  const queryKey = ['extension', extension, 'appeal', orgId];

  const appeal = useQuery({
    queryKey,
    queryFn: async () => appealOf(await fetch(`/appeal?orgId=${encodeURIComponent(orgId)}`)),
    staleTime: 60_000,
    retry: false,
  });

  const send = async (message: string) => {
    const response = await fetch('/appeal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orgId, message }),
    });

    return response.status === 429 ? null : appealOf(response);
  };

  const onSent = (sent: Appeal) => {
    queryClient.setQueryData(queryKey, sent);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {appeal.data ? (
        <Dialog.Trigger render={<Button variant="ghost" />}>
          <Badge variant="info">{t('sent')}</Badge>
        </Dialog.Trigger>
      ) : (
        <Dialog.Trigger render={<Button variant="outline" />} disabled={appeal.isPending}>
          {t('button')}
        </Dialog.Trigger>
      )}
      <Dialog.Content className="sm:max-w-md">
        <Dialog.Header>
          <Dialog.Title>{t('button')}</Dialog.Title>
          <Dialog.Description>{name}</Dialog.Description>
        </Dialog.Header>
        {appeal.isError && (
          <p role="alert" className="text-sm text-destructive-text">
            {t('failed')}
          </p>
        )}
        <AppealForm sent={appeal.data ?? null} send={send} onSent={onSent} />
      </Dialog.Content>
    </Dialog>
  );
};
