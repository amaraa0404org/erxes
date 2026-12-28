import type { FileBucket } from '~/modules/files/r2Storage';
import type { ComputeRunner } from '~/compute/bound';
import type { SendMail } from '~/modules/email/cloudflareMail';
import type { HandMessage, submitMessage } from '~/modules/agents/agentRun';
import type { recoverAgents } from '~/modules/agents/recovery';

/** Core runs as a Cloudflare Worker (`src/worker`), not in Node. */
export const onWorkers = navigator.userAgent === 'Cloudflare-Workers';

export type Argon2Cost = { memory: number; passes: number; parallelism: number };

export type Argon2id = (
  password: string,
  salt: Uint8Array,
  cost: Argon2Cost,
  tagLength: number,
) => Uint8Array;

/** What core reaches through a Worker's bindings instead of an address and keys. */
interface Bindings {
  /** The R2 bucket files are kept in with FILES_STORAGE=cloudflare. */
  files?: FileBucket;
  /** Sends email with EMAIL_DRIVER=cloudflare. */
  sendMail?: SendMail;
  /** Makes a compute runner for one job (`src/compute/worker.ts`). */
  runner?: () => ComputeRunner;
  /** Password hashing, where `node:crypto` has none. */
  argon2id?: Argon2id;
  /** Has a Worker go on with work after its answer (`~/lib/afterAnswer`). */
  waitUntil?: (work: Promise<unknown>) => void;
  /** `submitMessage` on the server that runs agents, for a request in one that doesn't. */
  submitMessage?: typeof submitMessage;
  /** `recoverAgents` there. */
  recoverAgents?: typeof recoverAgents;
  /** The name this server's leases carry, by which others reach it (`agentServer`). */
  server?: () => string;
  /** Hands messages to the server a lease names; null when nobody can reach it. */
  agentServer?: (owner: string) => HandMessage | null;
  /** Counts what fails, by organisation (`~/lib/failures`). */
  countFailure?: (failure: { orgId: string; path: string; code: string }) => void;
}

const bound: { current: Bindings } = { current: {} };

/** Called once, as the Worker loads, before core uses them. */
export const setBindings = (next: Bindings) => {
  bound.current = next;
};

/** The Worker's bindings; none in Node. */
export const bindings = () => bound.current;
