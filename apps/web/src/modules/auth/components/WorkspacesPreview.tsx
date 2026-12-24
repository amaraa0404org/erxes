import { Badge, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';

const WORKSPACES = ['Tuul Foods', 'Nomad Tours', 'Lake House'];

/** Rows of the pictured inbox: who wrote, and how long their message is. */
const ROWS = [
  { name: 'Sara', lines: 'w-4/5', unread: true },
  { name: 'Bold', lines: 'w-3/5', unread: false },
  { name: 'Nomin', lines: 'w-2/3', unread: true },
];

/** A picture of the app beside the sign-in form: several workspaces, one person. */
export const WorkspacesPreview = () => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

  return (
    <div
      aria-hidden
      className="flex w-full overflow-hidden rounded-2xl border border-white/60 bg-background/85 text-foreground shadow-2xl shadow-primary/20 backdrop-blur-xl dark:border-white/10 dark:shadow-black/50"
    >
      <div className="flex flex-col items-center gap-2 border-r border-border/60 bg-muted/30 px-2.5 py-3">
        {WORKSPACES.map((name, index) => (
          <span
            key={name}
            className={cn(
              'rounded-lg p-0.5',
              index === 0 && 'outline-2 outline-primary outline-solid',
            )}
          >
            <WorkspaceBadge name={name} size="xl" />
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
          <span className="truncate text-sm font-semibold">{WORKSPACES[0]}</span>
          <Badge variant="secondary" size="sm">
            {t('preview-new', '2 new')}
          </Badge>
        </div>
        <ul className="divide-y divide-border/60">
          {ROWS.map(({ name, lines, unread }) => (
            <li key={name} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary-text">
                {name.charAt(0)}
              </span>
              <span className="grid min-w-0 flex-1 gap-1.5">
                <span className="text-xs font-medium">{name}</span>
                <span className={cn('h-1.5 rounded-full bg-muted-foreground/20', lines)} />
              </span>
              {unread && <span className="size-2 shrink-0 rounded-full bg-primary" />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
