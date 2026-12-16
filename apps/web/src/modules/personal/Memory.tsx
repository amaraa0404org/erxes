import { orpc } from '@erxes/core-contract/client';
import { IconBrain, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Empty,
  IconTip,
  Input,
  Label,
  Spinner,
  Textarea,
  ToggleGroup,
  useConfirm,
} from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { ProfileCard, ProfileSection } from './ProfileSection';

type Note = Awaited<ReturnType<typeof orpc.personal.notes.call>>[number];

/** The kinds a note is, in the order the form offers them. */
const KINDS: readonly Note['kind'][] = ['memory', 'skill'];

const KIND_KEY: Record<Note['kind'], 'memoryKind' | 'skill'> = {
  memory: 'memoryKind',
  skill: 'skill',
};

/** A new memory or skill: what kind, its name and what the assistant should know or do. */
const NoteForm = ({ onSaved }: { onSaved: () => void }) => {
  const { t } = useTranslation('personal');
  const ids = { kind: useId(), name: useId(), content: useId() };
  const [kind, setKind] = useState<Note['kind']>('memory');
  const [name, setName] = useState('');
  const [content, setContent] = useState('');

  const add = useMutation(
    orpc.personal.remember.mutationOptions({
      onSuccess: () => {
        setName('');
        setContent('');
        onSaved();
      },
    }),
  );

  return (
    <ProfileCard title={t('addNote')}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate({ kind, name, content });
        }}
      >
        <div className="grid gap-1.5">
          <span id={ids.kind} className="text-sm font-medium">
            {t('type')}
          </span>
          <ToggleGroup
            aria-labelledby={ids.kind}
            variant="chip"
            className="justify-start"
            value={[kind]}
            onValueChange={([next]) => {
              const picked = KINDS.find((option) => option === next);

              if (picked) setKind(picked);
            }}
          >
            {KINDS.map((option) => (
              <ToggleGroup.Item key={option} value={option}>
                {t(KIND_KEY[option])}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.name}>{t('title')}</Label>
          <Input
            id={ids.name}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.content}>{t('instructions')}</Label>
          <Textarea
            id={ids.content}
            required
            value={content}
            onChange={(event) => setContent(event.target.value)}
          />
        </div>
        <ErrorLine error={add.error} />
        <div className="flex justify-end">
          <Button type="submit" disabled={add.isPending}>
            {add.isPending && <Spinner size="sm" />}
            {t('save')}
          </Button>
        </div>
      </form>
    </ProfileCard>
  );
};

const NoNotes = () => {
  const { t } = useTranslation('personal');

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBrain />
        </Empty.Media>
        <Empty.Title>{t('noNotes')}</Empty.Title>
        <Empty.Description>{t('noNotesHelp')}</Empty.Description>
      </Empty.Header>
    </Empty>
  );
};

/** A saved memory or skill, deleted after the person confirms. */
const NoteRow = ({ note, onGone }: { note: Note; onGone: () => void }) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const remove = useMutation(orpc.personal.forget.mutationOptions({ onSuccess: onGone }));
  const label = t('deleteNote', { name: note.name });

  return (
    <li className="flex items-start gap-3 p-4 text-sm">
      <div className="grid min-w-0 flex-1 gap-1.5 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{note.name}</span>
          <Badge variant={note.kind === 'skill' ? 'info' : 'secondary'}>
            {t(KIND_KEY[note.kind])}
          </Badge>
        </div>
        <p className="whitespace-pre-wrap text-muted-foreground">{note.content}</p>
        <ErrorLine error={remove.error} />
      </div>
      <IconTip label={label}>
        <Button
          size="icon"
          variant="ghost"
          aria-label={label}
          disabled={remove.isPending}
          onClick={() =>
            void confirm({
              message: label,
              options: { description: t('deleteNoteHelp'), okLabel: t('delete') },
            }).then(() => remove.mutate({ id: note.id }))
          }
        >
          <IconTrash />
        </Button>
      </IconTip>
    </li>
  );
};

/** `/profile/memory`: what the person's assistant remembers and knows how to do. */
export const MemoryPage = () => {
  const { t } = useTranslation('personal');
  const client = useQueryClient();
  const notes = useQuery(orpc.personal.notes.queryOptions());
  const refresh = () => void client.invalidateQueries({ queryKey: orpc.personal.notes.key() });

  return (
    <ProfileSection
      to={paths.personal.notes}
      title={t('memory')}
      icon={IconBrain}
      help={t('memoryHelp')}
    >
      <NoteForm onSaved={refresh} />
      <QueryState query={notes} isEmpty={(rows) => !rows.length} empty={<NoNotes />}>
        {(rows) => (
          <ul className="divide-y rounded-lg border bg-background">
            {rows.map((note) => (
              <NoteRow key={note.id} note={note} onGone={refresh} />
            ))}
          </ul>
        )}
      </QueryState>
    </ProfileSection>
  );
};
