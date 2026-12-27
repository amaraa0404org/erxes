import { JOB_QUESTION_MAX, PluginJobQuestion, PluginJobsDue } from '@erxes/core-contract';
import { sha256 } from '~/lib/crypto';
import { postOutbound } from '~/lib/outbound';
import { signJwt } from '~/lib/signing';
import { logger } from '~/logger';
import { PluginAnswered } from './pluginDelivery';

const log = logger.child({ component: 'plugin-jobs' });

/** So that a slow plugin's question and its retry end before the next minute's. */
const ANSWER_MS = 20_000;

/** An answer that names all of a question's organisations, and some. */
const ANSWER_BYTES = 100_000;

interface Question {
  plugin: string;
  /** The plugin's `api.url`. */
  url: string;
  /** The job. */
  name: string;
}

const askOnce = async ({ plugin, url, name }: Question, orgIds: string[]) => {
  const body = JSON.stringify(PluginJobQuestion.parse({ name, orgIds }));

  const token = await signJwt(
    { due: name, sha: sha256(body, 'base64url') },
    {
      typ: 'erxes-core-job-due+jwt',
      audience: plugin,
      subject: `due:${name}`,
      expiresInSeconds: 60,
    },
  );

  const answer = await postOutbound(
    `${url.replace(/\/+$/, '')}/jobs/${name}/due`,
    body,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'erxes-jobs/1',
    },
    { timeoutMs: ANSWER_MS, maxBytes: ANSWER_BYTES },
  );

  // Its server is older than its manifest: a deploy under way, or one rolled back.
  if (answer.status === 404) {
    log.warn({ plugin, job: name }, 'the plugin does not know the question; each gets its job');

    return orgIds;
  }

  if (answer.status !== 200) throw new PluginAnswered(plugin, answer.status, answer.body);

  const asked = new Set(orgIds);

  return PluginJobsDue.parse(JSON.parse(answer.body)).orgIds.filter((orgId) => asked.has(orgId));
};

/** Asks the plugin which of the organisations have something for its job to do. Throws without an answer. */
export const askWhoIsDue = async (question: Question, orgIds: string[]) => {
  const parts = Array.from({ length: Math.ceil(orgIds.length / JOB_QUESTION_MAX) }, (_, part) =>
    orgIds.slice(part * JOB_QUESTION_MAX, (part + 1) * JOB_QUESTION_MAX),
  );

  return (await Promise.all(parts.map((part) => askOnce(question, part)))).flat();
};
