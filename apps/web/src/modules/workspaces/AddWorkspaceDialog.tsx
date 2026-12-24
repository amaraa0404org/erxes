import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { Dialog, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { AddWorkspace } from './add/AddWorkspace';
import { openWorkspace } from './workspaces';

/** Adding a workspace from anywhere in the app: "+" in the workspace rail and on Profile. */
export const AddWorkspaceDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const person = useQuery(orpc.personal.get.queryOptions({ enabled: open }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content className="max-h-dvh overflow-y-auto">
        <Dialog.Header>
          <Dialog.Title>{t('title')}</Dialog.Title>
          <Dialog.Description>{t('subtitle')}</Dialog.Description>
        </Dialog.Header>
        {person.isPending && <Spinner area="lg" />}
        <ErrorLine error={person.error} />
        {person.data && (
          <AddWorkspace
            person={person.data}
            onOpen={(orgId) => openWorkspace(orgId)}
            onAdded={() => onOpenChange(false)}
          />
        )}
      </Dialog.Content>
    </Dialog>
  );
};
