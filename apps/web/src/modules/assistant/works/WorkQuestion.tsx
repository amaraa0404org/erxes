import type { AssistantWork } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconLock, IconSend2 } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, IconTip, Input } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { PermissionLabel } from './Escalation';
import { WorkActions, type WorkT } from './WorkParts';

/** The member's own words, for a question none of whose options fits. */
const ReplyBox = ({
  pending,
  t,
  onSend,
  onCancel,
}: {
  pending: boolean;
  t: WorkT;
  onSend: (text: string) => void;
  onCancel: () => void;
}) => {
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const words = text.trim();

  useEffect(() => box.current?.focus(), []);

  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();

        if (words && !pending) onSend(words);
      }}
    >
      <Input
        ref={box}
        value={text}
        maxLength={2000}
        aria-label={t('answer', 'Answer')}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;

          event.stopPropagation();
          onCancel();
        }}
      />
      <Button type="button" variant="ghost" tone="muted" className="shrink-0" onClick={onCancel}>
        {t('cancel', 'Cancel')}
      </Button>
      <IconTip label={t('send', 'Send')}>
        <Button
          type="submit"
          variant="outline"
          size="icon"
          className="shrink-0"
          aria-label={t('send', 'Send')}
          disabled={!words || pending}
        >
          <IconSend2 />
        </Button>
      </IconTip>
    </form>
  );
};

export const WorkQuestion = ({ work, t }: { work: AssistantWork; t: WorkT }) => {
  const client = useQueryClient();
  const [replying, setReplying] = useState(false);
  const other = useRef<HTMLButtonElement>(null);

  const answer = useMutation(
    orpc.assistantWorks.answer.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.assistantWorks.key() }),
    }),
  );

  if (!work.question) return null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-base font-medium">{work.question.text}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {work.question.options.map((option) => (
          <Button
            key={option}
            variant="outline"
            disabled={!work.canAnswer || answer.isPending}
            onClick={() => answer.mutate({ id: work.id, option })}
          >
            {option}
          </Button>
        ))}
        {work.canAnswer && (
          <Button
            ref={other}
            variant="outline"
            aria-expanded={replying}
            disabled={answer.isPending}
            onClick={() => setReplying(!replying)}
          >
            {t('other', 'Other…')}
          </Button>
        )}
        <WorkActions work={work} t={t} />
      </div>
      {work.canAnswer && replying && (
        <ReplyBox
          pending={answer.isPending}
          t={t}
          onSend={(text) => answer.mutate({ id: work.id, text })}
          onCancel={() => {
            setReplying(false);
            other.current?.focus();
          }}
        />
      )}
      {!work.canAnswer && work.question.permission && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <IconLock aria-hidden className="size-3" />
          <PermissionLabel action={work.question.permission} t={t} />
        </p>
      )}
      {answer.isError && <p className="text-xs text-destructive-text">{messageOf(answer.error)}</p>}
    </div>
  );
};
