import { IconChevronRight, IconTrash, IconUserStar, type Icon } from '@tabler/icons-react';
import { Button, Dialog } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { workspaceAddress } from '../workspaces';
import { deleteAddress } from './deleteLink';
import type { Leaving } from './lastOwner';

const Way = ({ icon: WayIcon, title, href }: { icon: Icon; title: string; href: string }) => (
  <li>
    <a
      href={href}
      className="group flex items-center gap-3 p-4 text-sm font-medium outline-none hover:bg-accent focus-visible:bg-accent"
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
      >
        <WayIcon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">{title}</span>
      <IconChevronRight
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
      />
    </a>
  </li>
);

/** The only owner wants to leave: somebody else becomes the owner, or the workspace goes. */
export const LastOwner = ({ leaving, onClose }: { leaving: Leaving; onClose: () => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { orgId, name, logoUrl, canMakeOwner, canDelete } = leaving;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Content>
        <div className="flex items-center gap-3">
          <WorkspaceBadge name={name} logoUrl={logoUrl} orgId={orgId} size="xl" />
          <Dialog.Title className="min-w-0">
            <span className="leading-6 wrap-anywhere">{t('only-owner', { name })}</span>
          </Dialog.Title>
        </div>
        <ul className="divide-y overflow-hidden rounded-lg border">
          {canMakeOwner && (
            <Way
              icon={IconUserStar}
              title={t('make-owner')}
              href={workspaceAddress(orgId, paths.settings.teamMembers)}
            />
          )}
          {canDelete && <Way icon={IconTrash} title={t('delete')} href={deleteAddress(orgId)} />}
        </ul>
        <Dialog.Footer>
          <Button variant="ghost" size="lg" onClick={onClose}>
            {t('cancel')}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};
