import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/** No call for this long: the first page has what it asked for. */
const QUIET = 400;

/** A page that never stops asking still counts as there after this. */
const LONGEST = 10_000;

/** Whether this tab's first page is there; it stays so on every later one. */
let settled = false;

const whenQuiet = (client: QueryClient, then: () => void) => {
  let quiet: ReturnType<typeof setTimeout> | undefined;

  const listen = () => {
    if (client.isFetching() > 0) {
      clearTimeout(quiet);
      quiet = undefined;
    } else {
      quiet ??= setTimeout(then, QUIET);
    }
  };

  const longest = setTimeout(then, LONGEST);
  const stop = client.getQueryCache().subscribe(listen);

  listen();

  return () => {
    clearTimeout(quiet);
    clearTimeout(longest);
    stop();
  };
};

/**
 * True once the first page this tab opened has its data, for what may wait until then: it doesn't
 * compete with the page for the line and the processor.
 */
export const usePageSettled = () => {
  const client = useQueryClient();
  const [done, setDone] = useState(settled);

  useEffect(() => {
    if (done) return undefined;

    return whenQuiet(client, () => {
      settled = true;
      setDone(true);
    });
  }, [client, done]);

  return done;
};
