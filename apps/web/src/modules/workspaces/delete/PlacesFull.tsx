import type { PersonalIdentity } from '@erxes/core-contract';
import { Button, buttonVariants, Dialog } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WorkspaceQuota } from '../add/WorkspaceQuota';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { deleteAddress } from './deleteLink';

/** Every place they have is taken: the workspaces in them, one of which can make room for `name`. */
export const PlacesFull = ({
  person,
  name,
  open,
  onClose,
}: {
  person: PersonalIdentity;
  name: string;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Content className="max-h-dvh overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Dialog.Title className="min-w-0">
            <span className="leading-6 wrap-anywhere">{t('make-room', { name })}</span>
          </Dialog.Title>
          <WorkspaceQuota person={person} />
        </div>
        <ul className="divide-y overflow-hidden rounded-lg border">
          {person.organizations
            .filter(({ owner }) => owner)
            .map((workspace) => (
              <li key={workspace.orgId} className="flex items-center gap-3 p-3">
                <WorkspaceBadge
                  name={workspace.name}
                  logoUrl={workspace.logoUrl}
                  orgId={workspace.orgId}
                  size="xl"
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {workspace.name}
                </span>
                <a
                  href={deleteAddress(workspace.orgId)}
                  aria-label={t('title', { name: workspace.name })}
                  className={buttonVariants({ variant: 'outline', tone: 'destructive' })}
                >
                  {t('delete-one')}
                </a>
              </li>
            ))}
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
