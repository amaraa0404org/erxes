import type { AssistantWork } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconLock, IconSend2 } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, IconTip, Input } from 'erxes-ui';
import { useState } from 'react';
import { PermissionLabel } from './Escalation';
import { WorkActions, type WorkT } from './WorkParts';

/** The member's own words, for a question none of whose options fits. */
const ReplyBox = ({
  pending,
  t,
  onSend,
}: {
  pending: boolean;
  t: WorkT;
  onSend: (text: string) => void;
}) => {
  const [text, setText] = useState('');
  const words = text.trim();

  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();

        if (words && !pending) onSend(words);
      }}
    >
      <Input
        value={text}
        maxLength={2000}
        aria-label={t('answer', 'Answer')}
        placeholder={t('or-reply', 'Or reply…')}
        onChange={(event) => setText(event.target.value)}
      />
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
        <WorkActions work={work} t={t} />
      </div>
      {work.canAnswer && (
        <ReplyBox
          pending={answer.isPending}
          t={t}
          onSend={(text) => answer.mutate({ id: work.id, text })}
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
