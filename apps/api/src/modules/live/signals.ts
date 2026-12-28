import type { StreamTopic } from '@erxes/core-contract';
import { PERSON_TOPICS, STREAM_TOPICS } from '@erxes/core-db/enums';

type PersonTopic = (typeof PERSON_TOPICS)[number];

/** What a committed change announces (`core_live_topic`, `core_live_person`), in organisation `o`. */
export type LiveSignal = { o: string } & (
  | {
      /** Topic `t` changed: for everyone in the organisation, or members `u`. */
      k: 'topic';
      t: StreamTopic;
      u: string[] | undefined;
    }
  /** Stop the run of agent storage `s`'s root conversation, on whichever server runs it. */
  | { k: 'agent-stop'; s: string }
  | { k: 'agent-evict'; s: string[] }
  | {
      /**
       * Member `w` is typing in chat conversation `c` (its thread `t`), as of `at`: for its people
       * `u` (everyone when absent).
       */
      k: 'typing';
      c: string;
      t: string | null;
      w: string;
      at: Date;
      u: string[] | undefined;
    }
  /** The organisation was opened, closed or deleted (`core_standing_changed`). */
  | { k: 'standing' }
  /** Many records changed at once (merge, import): refetch everything. */
  | { k: 'resync' }
  /** `t` changed for the person with account `a`, or whose email's SHA-256 is `e`. */
  | { k: 'person'; t: PersonTopic; a: string | null; e: string | null }
);

const PERSON: ReadonlySet<unknown> = new Set(PERSON_TOPICS);

const NAMED: ReadonlySet<unknown> = new Set([...STREAM_TOPICS, ...PERSON_TOPICS]);

/** Topics of one record, list or plugin: a prefix with what they are of. */
const OF_ONE =
  /^(timeline:[^]*:|automations\.runs:|webhooks\.deliveries:|broadcasts:|chat:|plugin:[^]*:)/;

const isPersonTopic = (topic: unknown): topic is PersonTopic => PERSON.has(topic);

/** The contract's `StreamTopic`, as `liveSignals.test.ts` holds it to. */
const isTopic = (topic: unknown): topic is StreamTopic =>
  NAMED.has(topic) || (typeof topic === 'string' && OF_ONE.test(topic));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isText = (value: unknown): value is string => typeof value === 'string';

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

const isTextOrNull = (value: unknown) => value === null || isText(value);

/** The members a signal is for; absent: everyone. */
const isAudience = (value: unknown) => value === undefined || isTexts(value);

const typingOf = (o: string, { c, t, w, at, u }: Record<string, unknown>): LiveSignal | null => {
  const when = new Date(isText(at) || typeof at === 'number' ? at : Number.NaN);

  if (Number.isNaN(when.getTime())) return null;

  return isText(c) && isTextOrNull(t) && isText(w) && isAudience(u)
    ? { o, k: 'typing', c, t, w, at: when, u }
    : null;
};

const signalOf = (said: unknown): LiveSignal | null => {
  if (!isObject(said) || !isText(said.o)) return null;

  const { o, k, t, s, u, a, e } = said;

  if (k === 'topic') return isTopic(t) && isAudience(u) ? { o, k, t, u } : null;

  if (k === 'typing') return typingOf(o, said);

  if (k === 'standing' || k === 'resync') return { o, k };

  if (k === 'person')
    return isPersonTopic(t) && isTextOrNull(a) && isTextOrNull(e) ? { o, k, t, a, e } : null;

  if (k === 'agent-stop') return isText(s) ? { o, k, s } : null;

  return k === 'agent-evict' && isTexts(s) ? { o, k, s } : null;
};

/**
 * What a notice on `core_live` says; null when it can't be read. By hand: Postgres's own functions
 * wrote it, and zod alone is three times as large as `erxes-live`, which must stay small.
 */
export const parseSignal = (payload: string) => {
  try {
    return signalOf(JSON.parse(payload));
  } catch {
    return null;
  }
};
