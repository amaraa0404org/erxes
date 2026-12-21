import { orpc } from '@erxes/core-contract/client';
import { IconBrain, IconPlus, IconSparkles, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  cn,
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

type Filter = 'all' | Note['kind'];

/** The kinds a note is, in the order the form offers them. */
const KINDS: readonly Note['kind'][] = ['memory', 'skill'];

const KIND_KEY: Record<Note['kind'], 'memoryKind' | 'skill'> = {
  memory: 'memoryKind',
  skill: 'skill',
};

/** Picks whether a note is a background memory or a reusable skill. */
const NoteKindToggle = ({
  kind,
  onChange,
}: {
  kind: Note['kind'];
  onChange: (next: Note['kind']) => void;
}) => {
  const { t } = useTranslation('personal');
  const labelId = useId();

  return (
    <div className="grid gap-1.5">
      <span id={labelId} className="text-xs font-medium text-muted-foreground uppercase">
        {t('type')}
      </span>
      <ToggleGroup
        aria-labelledby={labelId}
        variant="chip"
        className="justify-start"
        value={[kind]}
        onValueChange={([next]) => {
          const picked = KINDS.find((option) => option === next);

          if (picked) onChange(picked);
        }}
      >
        {KINDS.map((option) => (
          <ToggleGroup.Item key={option} value={option}>
            {option === 'skill' ? <IconSparkles /> : <IconBrain />}
            {t(KIND_KEY[option])}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup>
    </div>
  );
};

/** A new memory or skill: what kind, its name and what the assistant should know or do. */
const NoteForm = ({ onSaved }: { onSaved: () => void }) => {
  const { t } = useTranslation('personal');
  const ids = { name: useId(), content: useId(), form: useId() };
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

  const ready = Boolean(name.trim() && content.trim());

  return (
    <ProfileCard
      icon={IconPlus}
      title={t('addNote')}
      description={t('addNoteHelp')}
      footer={
        <>
          <span className="text-xs text-muted-foreground">{t('noteFooterHint')}</span>
          <Button type="submit" form={ids.form} disabled={!ready || add.isPending}>
            {add.isPending ? <Spinner size="sm" /> : <IconPlus />}
            {t('addInstruction')}
          </Button>
        </>
      }
    >
      <form
        id={ids.form}
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate({ kind, name: name.trim(), content: content.trim() });
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-leading">
          <NoteKindToggle kind={kind} onChange={setKind} />
          <div className="grid gap-1.5">
            <Label htmlFor={ids.name}>{t('title')}</Label>
            <Input
              id={ids.name}
              required
              placeholder={t('noteNamePlaceholder')}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.content}>{t('instructions')}</Label>
          <Textarea
            id={ids.content}
            required
            rows={3}
            placeholder={t('noteContentPlaceholder')}
            value={content}
            onChange={(event) => setContent(event.target.value)}
          />
        </div>
        <ErrorLine error={add.error} />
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
  const isSkill = note.kind === 'skill';

  return (
    <li className="group flex items-start gap-3.5 p-4 text-sm sm:px-5">
      <span
        aria-hidden
        className={cn(
          'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border',
          isSkill
            ? 'border-info/25 bg-info/10 text-info-text'
            : 'border-primary/20 bg-primary/10 text-primary-text',
        )}
      >
        {isSkill ? <IconSparkles className="size-4" /> : <IconBrain className="size-4" />}
      </span>
      <div className="grid min-w-0 flex-1 gap-1.5 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{note.name}</span>
          <Badge variant={isSkill ? 'info' : 'secondary'}>{t(KIND_KEY[note.kind])}</Badge>
        </div>
        <p className="leading-relaxed whitespace-pre-wrap text-muted-foreground">{note.content}</p>
        <ErrorLine error={remove.error} />
      </div>
      <IconTip label={label}>
        <Button
          size="icon"
          variant="ghost"
          tone="muted"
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

/** Saved memories and skills with a kind filter bar. */
const SavedNotes = ({ rows, onGone }: { rows: Note[]; onGone: () => void }) => {
  const { t } = useTranslation('personal');
  const [filter, setFilter] = useState<Filter>('all');
  const memoryCount = rows.filter((row) => row.kind === 'memory').length;
  const skillCount = rows.length - memoryCount;
  const shown = filter === 'all' ? rows : rows.filter((row) => row.kind === filter);

  return (
    <ProfileCard
      title={t('savedNotes')}
      badge={<Badge variant="muted">{rows.length}</Badge>}
      actions={
        <ToggleGroup
          aria-label={t('filterNotes')}
          variant="chip"
          value={[filter]}
          onValueChange={([next]) => {
            if (next === 'all' || next === 'memory' || next === 'skill') setFilter(next);
          }}
        >
          <ToggleGroup.Item value="all">
            {t('filterAll')} ({rows.length})
          </ToggleGroup.Item>
          <ToggleGroup.Item value="memory">
            {t('memoryKind')} ({memoryCount})
          </ToggleGroup.Item>
          <ToggleGroup.Item value="skill">
            {t('skill')} ({skillCount})
          </ToggleGroup.Item>
        </ToggleGroup>
      }
      bodyClassName="p-0"
    >
      {shown.length > 0 ? (
        <ul className="divide-y divide-border/70 border-t border-border/70">
          {shown.map((note) => (
            <NoteRow key={note.id} note={note} onGone={onGone} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-border/70 px-5 py-6 text-center text-sm text-muted-foreground">
          {t('noNotes')}
        </p>
      )}
    </ProfileCard>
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
        {(rows) => <SavedNotes rows={rows} onGone={refresh} />}
      </QueryState>
    </ProfileSection>
  );
};
