import { ListFilter, type TConditionGroup, ViewBar } from 'erxes-ui';
import { memberQueries } from '@erxes/core-contract/client';
import { parseAsBoolean, useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { useMemberFilterFields } from './header/useMemberFilterFields';
import { TeamMemberTopbar } from './header/TeamMemberTopbar';
import { TEAM_MEMBER_LIST } from './constants';
import { TeamMemberTable } from './TeamMemberTable';
import { useTeamMembers } from './useTeamMembers';
import { SettingsActions } from '../components/SettingsPage';

/** The list's filter, on the right of its bar as on customers, with how many members match. */
const TeamMemberFilter = () => {
  const { totalCount } = useTeamMembers();

  return (
    <ListFilter
      id={TEAM_MEMBER_LIST}
      fields={useMemberFilterFields()}
      members={memberQueries}
      totalCount={totalCount}
    />
  );
};

/** The filter that lists those switched off, to switch them back on. */
const DEACTIVATED: TConditionGroup = {
  match: 'all',
  rules: [{ path: 'subject.status', op: 'eq', value: 'disabled' }],
};

/**
 * Settings › Team › Members, as core's customers list draws itself: one bar with the list's
 * filter, which finds the deactivated too, then the members. One opens in core's side panel.
 */
export const TeamMembersPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'team-member' });
  const [deactivated] = useQueryState('deactivated', parseAsBoolean);

  // The address of the Deactivated tab the list had.
  if (deactivated) {
    const query = new URLSearchParams({ advanced: JSON.stringify(DEACTIVATED) });

    return <Navigate to={{ search: query.toString() }} replace />;
  }

  return (
    <>
      <SettingsActions>
        <TeamMemberTopbar />
      </SettingsActions>
      <ViewBar allLabel={t('all-team-members', 'All team members')}>
        <TeamMemberFilter />
      </ViewBar>
      <TeamMemberTable />
    </>
  );
};
