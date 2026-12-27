import type { User } from '@erxes/core-contract';
import { DateField, isAiMember, RecordTableInlineCell } from 'erxes-ui';
import { useDayPlaceholder } from '~/lib/dayPlaceholder';
import { useMemberPermissions, useTeamMemberEdit } from '../useTeamMembers';

/** Work start date cell, saved as soon as a day is picked or typed. */
export const TeamMemberWorkStartedField = ({ user }: { user: User }) => {
  const edit = useTeamMemberEdit();
  const permissions = useMemberPermissions(user);
  const dayPlaceholder = useDayPlaceholder();

  if (isAiMember(user)) return <RecordTableInlineCell />;

  return (
    <DateField
      value={user.workStartedDate}
      placeholder={dayPlaceholder}
      disabled={!permissions?.canEdit}
      onSave={(workStartedDate) => edit.mutate({ id: user.id, workStartedDate })}
    />
  );
};
