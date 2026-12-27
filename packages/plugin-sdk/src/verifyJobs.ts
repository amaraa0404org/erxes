import { PluginJobDelivery, PluginJobQuestion } from '@erxes/core-contract';
import { z } from 'zod';
import { bodyDigest, verifyCoreToken, type VerifyOptions } from './coreToken';
import { bearerOf } from './verify';

const JobClaims = z.object({ sha: z.string(), job: z.string(), org: z.string() });

/**
 * Verifies one attempt of a job core POSTed to `<api.url>/jobs/<name>` and
 * returns it: the token is core's, for this plugin, unexpired, and signs this
 * exact body (pass the raw body text). Throws if anything is off. Answer 2xx
 * when done; anything else retries. A job can run more than once: the
 * `Idempotency-Key` header is its `jobId`.
 */
export const verifyCoreJob = async (
  authorization: string | undefined | null,
  rawBody: string,
  options: VerifyOptions,
): Promise<PluginJobDelivery> => {
  const token = bearerOf(authorization);

  if (!token) throw new Error('no core token');

  const claims = await verifyCoreToken(token, options, 'erxes-core-job+jwt', JobClaims);

  if (claims.sha !== (await bodyDigest(rawBody)))
    throw new Error('the body does not match the token');

  const job = PluginJobDelivery.parse(JSON.parse(rawBody));

  if (job.jobId !== claims.job || job.orgId !== claims.org)
    throw new Error('the job does not match the token');

  return job;
};

const QuestionClaims = z.object({ sha: z.string(), due: z.string() });

/**
 * Verifies the question core POSTs to `<api.url>/jobs/<name>/due` before it queues a job the
 * manifest marks `onlyWhenDue`, and returns it: the token is core's, for this plugin, unexpired,
 * and signs this exact body (pass the raw body text). It names many organisations, so the token
 * is for none. Answer `{ orgIds }` (`PluginJobsDue`) within 20 seconds: those with something to
 * do, which `dueOrganizations` finds.
 */
export const verifyCoreJobQuestion = async (
  authorization: string | undefined | null,
  rawBody: string,
  options: VerifyOptions,
): Promise<PluginJobQuestion> => {
  const token = bearerOf(authorization);

  if (!token) throw new Error('no core token');

  const claims = await verifyCoreToken(token, options, 'erxes-core-job-due+jwt', QuestionClaims);

  if (claims.sha !== (await bodyDigest(rawBody)))
    throw new Error('the body does not match the token');

  const question = PluginJobQuestion.parse(JSON.parse(rawBody));

  if (question.name !== claims.due) throw new Error('the question does not match the token');

  return question;
};
