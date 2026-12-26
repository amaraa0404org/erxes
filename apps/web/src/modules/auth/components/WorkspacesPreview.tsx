import { IconChevronDown } from '@tabler/icons-react';
import { Badge, cn } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { previewNamesState } from './previewNames';

/** Whose picture it is until the person names their own. */
const WORKSPACE = 'Tuul Foods';

/** Rows of the pictured inbox: who wrote, and how long their message is. */
const ROWS = [
  { name: 'Sara', lines: 'w-4/5', unread: true },
  { name: 'Bold', lines: 'w-3/5', unread: false },
  { name: 'Nomin', lines: 'w-2/3', unread: true },
  { name: 'Temuulen', lines: 'w-1/2', unread: false },
];

const Face = ({ name, className }: { name: string; className?: string }) => (
  <span
    className={cn(
      'flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary-text uppercase',
      className,
    )}
  >
    {name.charAt(0)}
  </span>
);

/** The app beside the sign-in form, with the names the person types as its own. */
export const WorkspacesPreview = () => {
  const { t } = useAuthWords();
  const names = useAtomValue(previewNamesState);
  const person = names.person.trim();

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-white/20 bg-background/90 text-foreground shadow-2xl shadow-black/40 backdrop-blur-xl">
      <div className="flex h-14 items-center gap-2.5 border-b border-border/60 bg-muted/40 px-4">
        <WorkspaceBadge name={names.workspace.trim() || WORKSPACE} size="sm" />
        <span className="min-w-0 truncate font-semibold">
          {names.workspace.trim() || WORKSPACE}
        </span>
        <IconChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          <Badge variant="secondary" size="sm">
            {t('preview-new', '2 new')}
          </Badge>
          {person && <Face name={person} className="bg-primary text-primary-foreground" />}
        </span>
      </div>
      <ul className="divide-y divide-border/60">
        {ROWS.map(({ name, lines, unread }) => (
          <li key={name} className="arrive flex items-center gap-3 px-5 py-3.5">
            <Face name={name} />
            <span className="grid min-w-0 flex-1 gap-1.5">
              <span className="text-xs font-medium">{name}</span>
              <span className={cn('h-1.5 rounded-full bg-muted-foreground/20', lines)} />
            </span>
            {unread && <span className="size-2 shrink-0 rounded-full bg-primary" />}
          </li>
        ))}
      </ul>
    </div>
  );
};
