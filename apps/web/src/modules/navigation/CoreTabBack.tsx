import type { PersonalIdentity } from '@erxes/core-contract';
import { BackButton } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { losesChanges } from '~/lib/useLeaveWarning';
import { paths } from '~/lib/paths';
import { lastWorkspaceState, linkHref, workspaceAddress } from '~/modules/workspaces/workspaces';
import type { NavApp } from './apps';
import { useCoreTabSide, useCoreTabVertical } from './coreTabSide';
import { levelUp } from './levelUp';
import { useTrip } from './returnTrip';
import { useGoBack } from './useGoBack';
import { useLeaveConfirm } from './useLeaveConfirm';

/** The bar's first button in a workspace; on a detour it names the place it goes back to. */
export const WorkspaceBack = ({ apps }: { apps: NavApp[] }) => {
  const trip = useTrip();
  const confirmLeave = useLeaveConfirm();

  const goBack = useGoBack((place) => {
    const to = levelUp(place, apps);

    return to === null ? null : { to };
  });

  return (
    <BackButton
      side={useCoreTabSide()}
      compact={useCoreTabVertical()}
      place={trip?.place}
      href={trip ? linkHref(trip.from) : goBack?.href}
      onGo={trip ? () => confirmLeave(losesChanges(), trip.end) : goBack?.go}
    />
  );
};

/** The bar's first button on Profile, which is a level under the workspace used last. */
export const ProfileBack = ({ person }: { person: PersonalIdentity }) => {
  const last = useAtomValue(lastWorkspaceState);

  const workspace =
    person.organizations.find(({ orgId }) => orgId === last) ?? person.organizations[0];

  const goBack = useGoBack(({ pathname }) => {
    if (pathname !== paths.personal.root) return { to: paths.personal.root };

    return workspace ? { to: workspaceAddress(workspace.orgId), loads: true } : null;
  });

  return <BackButton side={useCoreTabSide()} href={goBack?.href} onGo={goBack?.go} />;
};
