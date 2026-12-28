import { IconCreditCard, IconLogout, IconSettings } from '@tabler/icons-react';
import { DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { useLeaveWorkspace } from './useLeaveWorkspace';
import { useIsClosed } from '~/modules/plan/usePlan';
import { OrganizationItems } from './OrganizationItems';
import { useWorkspaces } from './workspaces';

/** Leaving the workspace this page is in goes to the person's others. */
const LeaveItem = ({ apart }: { apart: boolean }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const current = useWorkspaces()?.current;
  const { ask, leaving } = useLeaveWorkspace(() => window.location.assign(paths.home));

  return current ? (
    <>
      {apart && <DropdownMenu.Separator />}
      <DropdownMenu.Item variant="destructive" disabled={leaving} onClick={() => ask(current)}>
        <IconLogout />
        {t('leave')}
      </DropdownMenu.Item>
    </>
  ) : null;
};

/** What is done to the workspace this page is in. Loaded when its menu opens. */
export const WorkspaceMenuItems = () => {
  const { t } = useTranslation('workspace');
  const billing = useBillingEnabled();
  const closed = useIsClosed();
  const personal = useWorkspaces()?.personal === true;

  return (
    <>
      {!personal && <OrganizationItems />}
      {!closed && (
        <DropdownMenu.LinkItem render={<Link to={paths.settings.general} />}>
          <IconSettings />
          {t('workspaces.settings')}
        </DropdownMenu.LinkItem>
      )}
      {billing && !closed && (
        <DropdownMenu.LinkItem render={<Link to={paths.settings.billing} />}>
          <IconCreditCard />
          {t('billing.title')}
        </DropdownMenu.LinkItem>
      )}
      {personal && <LeaveItem apart={!closed} />}
    </>
  );
};
