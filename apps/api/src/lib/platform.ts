import type { FileBucket } from '~/modules/files/r2Storage';
import type { ComputeRunner } from '~/compute/bound';
import type { SendMail } from '~/modules/email/cloudflareMail';
import type { Conversation } from '~/modules/agents/recovery';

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
  /** Resumes a conversation in its organisation's core; false when it can't. */
  resumeAgent?: (conversation: Conversation) => Promise<boolean>;
}

const bound: { current: Bindings } = { current: {} };

/** Called once, as the Worker loads, before core uses them. */
export const setBindings = (next: Bindings) => {
  bound.current = next;
};

/** The Worker's bindings; none in Node. */
export const bindings = () => bound.current;
