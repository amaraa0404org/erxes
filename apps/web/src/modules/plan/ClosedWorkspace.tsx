import { orpc } from '@erxes/core-contract/client';
import { IconLock, IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useBillingEnabled, useHostContactExtension } from '~/modules/extensions/useExtensionSlots';
import { ClosedOwners } from './ClosedOwners';
import { ContactHostButton } from './ContactHostButton';
import { deleteAddress } from '~/modules/workspaces/delete/deleteLink';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { usePlan } from './usePlan';

/** In place of every page of a closed workspace, with the reason for its owners and admins. */
export const ClosedWorkspace = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'closed' });
  const billing = useBillingEnabled();
  const { closedReason: reason, owners = [] } = usePlan().data ?? {};
  const current = useWorkspaces()?.current;
  const isOwner = current?.owner === true;
  const person = useQuery(orpc.personal.get.queryOptions({ enabled: isOwner, retry: false }));
  // It is theirs, closed or not.
  const mayDelete = isOwner && person.data?.canCreate;
  const host = useHostContactExtension();
  const mayContact = isOwner && host;

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Empty>
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconLock />
          </Empty.Media>
          <Empty.Title>{t('title')}</Empty.Title>
          {reason && (
            <Empty.Description className="whitespace-pre-line">{reason}</Empty.Description>
          )}
        </Empty.Header>
        {owners.length > 0 && (
          <Empty.Content>
            <ClosedOwners owners={owners} />
          </Empty.Content>
        )}
        {(billing || mayContact || mayDelete) && (
          <Empty.Content>
            {billing && (
              <Link to={paths.settings.billing} className={buttonVariants()}>
                {t('open-billing')}
              </Link>
            )}
            {mayContact && current && (
              <ContactHostButton
                extension={mayContact}
                orgId={current.orgId}
                name={current.name}
                inWorkspace
              />
            )}
            {mayDelete && current && (
              <a
                href={deleteAddress(current.orgId)}
                className={buttonVariants({ variant: 'ghost', tone: 'muted' })}
              >
                <IconTrash />
                {t('delete')}
              </a>
            )}
          </Empty.Content>
        )}
      </Empty>
    </div>
  );
};
