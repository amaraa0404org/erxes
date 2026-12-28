import type { LiveSignal } from './signals';

/** How far back signals are kept. */
const KEPT_MS = 60_000;

/** Most signals kept: a burst leaves less than a minute of them. */
const KEPT_MAX = 10_000;

/** Servers' clocks differ a little, and what changed a moment before may only be announced now. */
export const MARGIN_MS = 2000;

/** What a browser knows: all there was until `since`, by a server's clock. */
export interface Known {
  since: number;
  /** The server that told it, and may have stopped since; null when it has all that one had. */
  run: string | null;
}

/** Whoever typed a moment ago has stopped, or says so again; no browser hears of agents. */
const isPassing = ({ k }: LiveSignal) =>
  k === 'typing' || k === 'agent-stop' || k === 'agent-evict';

/**
 * The signals of the last minute, for a browser that says until when it knows everything: it hears
 * what changed since, and needn't ask for everything again.
 */
export const recentSignals = () => {
  let kept: { at: number; signal: LiveSignal }[] = [];
  /** Since when none is missing; null while the server can't listen. */
  let from: number | null = null;

  const forget = () => {
    const oldest = Date.now() - KEPT_MS;
    const firstKept = kept.findIndex(({ at }) => at >= oldest);

    // Seldom moved: only once as many are old as are kept.
    if (firstKept < 0 || firstKept * 2 > kept.length) {
      kept = firstKept < 0 ? [] : kept.slice(firstKept);
      from = Math.max(from ?? 0, oldest);
    }

    if (kept.length > KEPT_MAX) {
      kept = kept.slice(KEPT_MAX / 2);
      // Others of the same moment may be gone.
      from = (kept[0]?.at ?? Date.now()) + 1;
    }
  };

  return {
    /** From now on it hears every signal, or none any more. */
    setListening: (isListening: boolean) => {
      kept = [];
      from = isListening ? Date.now() : null;
    },
    add: (signal: LiveSignal) => {
      if (from === null || isPassing(signal)) return;

      kept.push({ at: Date.now(), signal });
      forget();
    },
    /**
     * What was heard since `mark`, a time by a server's clock; null when some may be missing, or
     * when no server's clock can have shown it yet.
     */
    since: (mark: number) => {
      const start = mark - MARGIN_MS;

      if (from === null || start < from || mark > Date.now() + MARGIN_MS) return null;

      const before = kept.findLastIndex(({ at }) => at < start);

      return kept.slice(before + 1).map(({ signal }) => signal);
    },
  };
};
