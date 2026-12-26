import {
  IconBuildingStore,
  IconCreditCard,
  IconHome,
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
import { useWorkspaces } from './workspaces';

/** Leaving the workspace this page is in goes to the person's others. */
const LeaveItem = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const current = useWorkspaces()?.current;
  const { ask, leaving } = useLeaveWorkspace(() => window.location.assign(paths.home));

  return current ? (
    <>
      <DropdownMenu.Separator />
      <DropdownMenu.Item variant="destructive" disabled={leaving} onClick={() => ask(current)}>
        <IconLogout />
        {t('leave')}
      </DropdownMenu.Item>
    </>
  ) : null;
};

/** What is done to the workspace this page is in. Loaded when its menu opens. */
export const WorkspaceMenuItems = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const can = useCan();
  const billing = useBillingEnabled();
  const personal = useWorkspaces()?.personal === true;

  return (
    <>
      <DropdownMenu.LinkItem render={<Link to={paths.home} />}>
        <IconHome />
        {t('home')}
      </DropdownMenu.LinkItem>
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
      {billing && (
        <DropdownMenu.LinkItem render={<Link to={paths.settings.billing} />}>
          <IconCreditCard />
          {t('billing')}
        </DropdownMenu.LinkItem>
      )}
      {personal && <LeaveItem />}
    </>
  );
};
