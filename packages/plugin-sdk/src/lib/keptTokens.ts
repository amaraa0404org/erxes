/**
 * Tokens, each kept until `renewMs` before it ends. Calls that need one at once share a request for
 * it, but not on Cloudflare Workers: there a request for a token ends with the call that made it,
 * and another one waiting for it would wait for ever.
 */
export const keptTokens = <T extends { token: string }>(
  endsAt: (kept: T) => number,
  renewMs: number,
) => {
  const tokens = new Map<string, T>();
  const requests = new Map<string, Promise<T>>();

  /**
   * The token under `key`, else what `request` answers. `refused` is one that was just turned down:
   * it is replaced once, for every call that failed with it.
   */
  return async (key: string, request: () => Promise<T>, refused?: string) => {
    const kept = tokens.get(key);

    if (kept && kept.token !== refused && endsAt(kept) - Date.now() > renewMs) return kept;

    const ask = async () => {
      const token = await request();

      tokens.set(key, token);

      return token;
    };

    if (navigator.userAgent === 'Cloudflare-Workers') return ask();

    const asked = requests.get(key) ?? ask().finally(() => requests.delete(key));

    requests.set(key, asked);

    return asked;
  };
};
