import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';

/**
 * The query's error, kept while it is asked again: TanStack Query goes back to pending then, and
 * a page shown for the error (signing in, on its second step) would start over.
 */
export const useLastError = ({ isPending, error }: Pick<UseQueryResult, 'isPending' | 'error'>) => {
  const [last, setLast] = useState(error);

  if (!isPending && error !== last) setLast(error);

  return isPending ? last : error;
};
