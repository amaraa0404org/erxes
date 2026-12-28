import type { coreContract } from '@erxes/core-contract';
import { users, withOrg, withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { verifyJwt } from '~/lib/signing';
import { checkSecondStep } from '../auth/twoFactor.service';
import { useAccountCode } from './codes';
import { attach, claimMembers, UNLOCK } from './claimMembers';
import { proveEmail } from './provenEmail';
import type { Person } from './session';

const Unlock = z.object({ sub: z.string(), org: z.string(), user: z.string(), sv: z.int() });

/** Adds the workspaces of another email of the person's, proved with a code sent there. */
export const claimWorkspaces = async (person: Person, email: string, code: string) => {
  await useAccountCode(email, code);

  // Their own, moved here with them: the code is news even when no workspace comes with it.
  const proves = email === person.email && !person.emailVerified;

  if (proves) await proveEmail(person);

  const { added, locked } = await claimMembers(person.accountId, email, true);

  if (!proves && !added.length && !locked.length) {
    throw fail('NOT_FOUND', `${email} is in no workspace that isn't on your account already`);
  }

  return { added, locked };
};

/** Adds a workspace whose member has two-factor sign-in, once their code is right. */
export const unlockWorkspace = async (
  person: Person,
  input: InferContractRouterInputs<typeof coreContract>['personal']['unlock'],
) => {
  const ticket = await verifyJwt(input.ticket, Unlock, UNLOCK).catch(() => null);

  if (!ticket || ticket.sub !== person.accountId) {
    throw fail('CHALLENGE_EXPIRED', 'Start adding the workspace again');
  }

  await checkSecondStep(ticket.org, ticket.user, input);

  const [member] = await withOrg(ticket.org, (tx) =>
    tx
      .select({ orgId: users.orgId, id: users.id, sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, ticket.user))
      .limit(1),
  );

  if (member?.sessionVersion !== ticket.sv) {
    throw fail('CHALLENGE_EXPIRED', 'Start adding the workspace again');
  }

  await withSystem('unlock a workspace', (tx) => attach(tx, person.accountId, member));

  return { orgId: ticket.org };
};
