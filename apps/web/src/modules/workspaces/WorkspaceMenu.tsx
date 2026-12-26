import {
  IconBuildingStore,
  IconChevronDown,
  IconCreditCard,
  IconHome,
  IconLogout,
  IconMenu2,
  IconSettings,
  IconUserPlus,
} from '@tabler/icons-react';
import { DropdownMenu, Spinner } from 'erxes-ui';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { lazyNamed } from '~/lib/lazyNamed';
import { paths } from '~/lib/paths';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';
import { useCan, useSession } from '~/modules/auth/session';
import { useCoreTabSide, useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { BarButton } from '~/modules/navigation/CoreTabControls';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { useLeaveWorkspace } from './useLeaveWorkspace';
import { WorkspaceBadge } from './WorkspaceBadge';
import { useBillingEnabled } from '~/modules/extensions/useExtensionSlots';
import { useWorkspaces, type WorkspaceState } from './workspaces';

const WorkspacesSheet = lazyNamed(() => import('./WorkspacesSheet'), 'WorkspacesSheet');

/** On a narrow screen: opens the person's workspaces, which a wide one shows in the rail. */
export const WorkspacesButton = ({ state }: { state: WorkspaceState }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const [open, setOpen] = useState(false);

  return (
    <>
      <BarButton aria-label={t('yours')} aria-expanded={open} onClick={() => setOpen(true)}>
        <IconMenu2 className="size-4" />
      </BarButton>
      <Suspense fallback={<Spinner size="sm" />}>
        {open && <WorkspacesSheet state={state} onClose={() => setOpen(false)} />}
      </Suspense>
    </>
  );
};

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

/** The workspace this page is in, first in the bar: its name, and what is done to all of it. */
export const WorkspaceMenu = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { name, logoUrl } = useSession().organization;
  const can = useCan();
  const billing = useBillingEnabled();
  const personal = useWorkspaces()?.personal === true;
  const vertical = useCoreTabVertical();
  const narrow = useNarrowScreen();
  const side = useCoreTabSide();
  const label = t('menu', { name });

  return (
    <DropdownMenu>
      <CoreTabTooltip label={name}>
        <DropdownMenu.Trigger render={<BarButton named={!vertical} aria-label={label} />}>
          {/* Beside the rail, whose marked tile is this same badge, the name is enough. */}
          {(vertical || narrow || !personal) && (
            <WorkspaceBadge name={name} logoUrl={logoUrl} size="sm" />
          )}
          {!vertical && (
            <>
              <span className="hidden max-w-36 truncate font-semibold sm:inline md:max-w-52">
                {name}
              </span>
              <IconChevronDown className="hidden size-3.5 text-muted-foreground sm:block" />
            </>
          )}
        </DropdownMenu.Trigger>
      </CoreTabTooltip>
      <DropdownMenu.Content align="start" side={side} sideOffset={8} className="w-60 min-w-60!">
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
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
