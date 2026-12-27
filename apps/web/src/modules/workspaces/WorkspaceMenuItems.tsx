import {
  IconBuildingStore,
  IconCreditCard,
  IconLogout,
  IconSettings,
  IconUserPlus,
} from '@tabler/icons-react';
import { DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { useLeaveWorkspace } from './useLeaveWorkspace';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { useIsClosed } from '~/modules/plan/usePlan';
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

/** The workspace's own pages, which it has while it is open. */
const PageItems = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const can = useCan();

  return (
    <>
      {can('team.invite') && (
        <DropdownMenu.LinkItem render={<Link to={paths.settings.teamMembers} />}>
          <IconUserPlus />
          {t('invite')}
        </DropdownMenu.LinkItem>
      )}
      <DropdownMenu.LinkItem render={<Link to={paths.settings.general} />}>
        <IconSettings />
        {t('settings')}
      </DropdownMenu.LinkItem>
      <DropdownMenu.LinkItem render={<Link to={paths.marketplace.root} />}>
        <IconBuildingStore />
        {t('marketplace')}
      </DropdownMenu.LinkItem>
    </>
  );
};

/** What is done to the workspace this page is in. Loaded when its menu opens. */
export const WorkspaceMenuItems = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const closed = useIsClosed();
  const billing = useBillingEnabled();
  const personal = useWorkspaces()?.personal === true;

  return (
    <>
      {!closed && <PageItems />}
      {billing && (
        <DropdownMenu.LinkItem render={<Link to={paths.settings.billing} />}>
          <IconCreditCard />
          {t('billing')}
        </DropdownMenu.LinkItem>
      )}
      {personal && <LeaveItem apart={!closed || billing} />}
    </>
  );
};
