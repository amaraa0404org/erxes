import { skipToken, useQuery } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { stored } from 'erxes-ui';
import { useEffect } from 'react';
import { z } from 'zod';

/**
 * A tab opened before an update still knows the old build's file names, and the server only has
 * the new files, so the first page it hasn't loaded yet fails with this error. A reload picks up
 * the new build; nothing else recovers it.
 */
const isStaleBuildError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === 'ChunkLoadError' ||
    /Loading (CSS )?chunk \S+ failed/.test(error.message) ||
    isStaleBuildError(error.cause));

/** The file whose load failed, where the error names it. */
const fileOf = (error: unknown): string | undefined => {
  if (!(error instanceof Error)) return undefined;

  return 'request' in error && typeof error.request === 'string'
    ? error.request
    : fileOf(error.cause);
};

/** Whether the server no longer has `file`. A lost connection fails a load with the same error. */
const isGone = async (file: string) => {
  try {
    const { status } = await fetch(file, { method: 'HEAD', cache: 'no-store' });

    return status === 404;
  } catch {
    return false;
  }
};

/** At most one reload a minute, so a file that is really missing can't reload the tab forever. */
const RELOAD_GAP_MS = 60_000;

const reloadedAtState = stored({
  key: 'erxes:stale-build:reloaded-at',
  schema: z.number(),
  initial: 0,
  session: true,
});

/**
 * Reloads the tab when `error` comes from an update made since it opened; true for such errors.
 * A file the server still has only failed on the way: a reload would lose what somebody typed.
 */
export const useStaleBuildReload = (error: unknown) => {
  const failed = isStaleBuildError(error);
  const file = failed ? fileOf(error) : undefined;

  const { data: gone } = useQuery({
    queryKey: ['stale-build', file],
    queryFn: file === undefined ? skipToken : () => isGone(file),
    networkMode: 'always',
  });

  const stale = failed && (file === undefined || gone === true);
  const [reloadedAt, setReloadedAt] = useAtom(reloadedAtState);

  useEffect(() => {
    if (!stale || Date.now() - reloadedAt < RELOAD_GAP_MS) return;

    setReloadedAt(Date.now());
    window.location.reload();
  }, [stale, reloadedAt, setReloadedAt]);

  return stale;
};
