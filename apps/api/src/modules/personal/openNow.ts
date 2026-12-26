import { memberOf } from '~/http/members';
import { workspaceUnavailable } from '~/http/requestedOrg';
import { organizationDisabled } from '~/modules/plans/access';
import { entitlementsOf } from '~/modules/plans/entitlements';
import { accessible } from './membership';
import type { Person } from './session';

/** The workspaces this session opens now, without those that are closed. */
export const openNow = async (person: Person) => {
  const rows = await accessible(person);
  const plans = await Promise.all(rows.map((row) => entitlementsOf(row.orgId)));

  return rows.filter((_row, index) => !organizationDisabled(plans[index] ?? null));
};

/** The person's member in `orgId`, while this session opens it. */
export const memberIn = async (person: Person, orgId: string) => {
  const row = (await openNow(person)).find((open) => open.orgId === orgId);
  const member = row && (await memberOf(orgId, row.userId, row.version));

  if (!member) throw workspaceUnavailable();

  return member;
};
