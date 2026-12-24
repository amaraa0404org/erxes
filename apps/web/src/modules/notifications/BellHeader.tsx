import { IconChecks, IconInbox } from '@tabler/icons-react';
import { Button, buttonVariants, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { targetHref, type WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';

/** An unread count as the bell and the tab title show it. */
export const shownCount = (count: number) => (count > 99 ? '99+' : String(count));

/**
 * The panel's title, Mark all read for what it shows, and the way to the full inbox: this
 * tab's, or another organisation's in that organisation.
 */
export const BellHeader = ({
  unread,
  marking,
  onMarkAll,
  inboxPath,
  inboxIn,
  inboxShown = true,
  onLeave,
}: {
  unread: number;
  marking: boolean;
  onMarkAll: () => void;
  inboxPath: string;
  /** The organisation whose inbox opens; this tab's when left out. */
  inboxIn?: WorkspaceTarget;
  /** False where no inbox has an address: outside every organisation, with several shown. */
  inboxShown?: boolean;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const label = t('open-inbox', 'Open inbox');
  const className = cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-7');

  return (
    <div className="flex items-center justify-between border-b px-3 py-2">
      <span className="text-sm font-semibold">{t('title', 'Notifications')}</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" disabled={!unread || marking} onClick={onMarkAll}>
          <IconChecks className="size-4" />
          {t('mark-all-read', 'Mark all read')}
        </Button>
        {inboxShown &&
          (inboxIn && !inboxIn.current ? (
            <a
              href={targetHref(inboxIn, inboxPath)}
              onClick={onLeave}
              aria-label={label}
              className={className}
            >
              <IconInbox className="size-4" />
            </a>
          ) : (
            <Link to={inboxPath} onClick={onLeave} aria-label={label} className={className}>
              <IconInbox className="size-4" />
            </Link>
          ))}
      </div>
    </div>
  );
};
