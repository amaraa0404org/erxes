import type { coreContract } from '@erxes/core-contract';
import { caller, requestOrgId, withOrg } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { SignJWT } from 'jose';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { logger } from '~/logger';
import { seatCount } from '~/modules/saas/workspace';

const log = logger.child({ component: 'billing' });

/** Billing's answer: a JSON object, or `{ message }` with a 4xx or 5xx status. */
const Answer = z.record(z.string(), z.unknown());
const Refusal = z.object({ message: z.string().min(1).max(500) });

/** How long core's assertion to billing lasts; billing refuses older ones. */
const ASSERTION_SECONDS = 60;

const unavailable = (message = 'Billing is not available right now: try again later') =>
  fail('BILLING_UNAVAILABLE', message);

/**
 * Core vouches for the caller to billing: this member of this organisation, whether they are its
 * owner now and its seats. HS256 with BILLING_SHARED_SECRET, for one minute.
 */
const assertionFor = (orgId: string, secret: string, seats: number) => {
  const who = caller('user');
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ org: orgId, owner: who.role === 'owner' && !who.support, members: seats })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('erxes-core')
    .setAudience('erxes-billing')
    .setSubject(who.userId)
    .setIssuedAt(now)
    .setExpirationTime(now + ASSERTION_SECONDS)
    .sign(new TextEncoder().encode(secret));
};

/** Billing's answer, passed on: its object, or its refusal with its message and status. */
const answerOf = async (response: Response, operation: string) => {
  const body: unknown = await response.json().catch(() => null);

  if (response.ok) {
    const answer = Answer.safeParse(body);

    if (answer.success) return answer.data;

    log.warn({ operation, status: response.status }, 'billing answered without an object');

    throw unavailable();
  }

  if (response.status >= 500) {
    log.warn({ operation, status: response.status }, 'billing failed');

    throw unavailable();
  }

  const message = Refusal.safeParse(body).data?.message ?? 'Billing refused this operation';

  throw fail('BILLING_REFUSED', message, { status: response.status });
};

/**
 * Runs one billing operation for the request's organisation (its home or `X-Erxes-Org` one),
 * which `organizationId` must name: the browser never chooses whom billing acts for. Called
 * outside a transaction, since it waits on billing.
 */
export const runBilling = async (
  input: InferContractRouterInputs<typeof coreContract>['workspaces']['billing'],
) => {
  const { url, secret } = config.billing;

  if (!url || !secret) throw unavailable('Billing is not set up on this server');

  const orgId = requestOrgId();

  if (input.organizationId !== orgId) {
    throw fail('WORKSPACE_UNAVAILABLE', 'Open billing from the organisation it belongs to');
  }

  const who = caller('user');

  if (who.apiKeyId || who.via) throw fail('NOT_ALLOWED', 'Billing needs a signed-in member');

  const seats = await withOrg(orgId, (tx) => seatCount(tx));
  const token = await assertionFor(orgId, secret, seats);

  const response = await fetch(`${url}/v1/organizations/${encodeURIComponent(orgId)}/billing`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ operation: input.operation, input: input.input }),
    signal: AbortSignal.timeout(15_000),
  }).catch((error: unknown) => {
    log.warn({ err: error, operation: input.operation }, 'billing did not answer');

    throw unavailable();
  });

  return answerOf(response, input.operation);
};
