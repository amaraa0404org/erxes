import { isApiError, orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use } from 'react';

/** Whose account the page is about: a person's, or a member's where a server has one workspace. */
export type Owner = 'personal' | 'auth';

export const useSecurityQuery = (owner: Owner) =>
  // Whether this browser confirmed goes stale by itself: read again each time the page opens.
  useQuery(orpc[owner].security.queryOptions({ staleTime: 0 }));

interface Confirming {
  owner: Owner;
  /** Asks the person to confirm it is them; false when they close the dialog instead. */
  ask: () => Promise<boolean>;
}

export const ConfirmingContext = createContext<Confirming | null>(null);

export const useConfirming = () => {
  const confirming = use(ConfirmingContext);

  if (!confirming) throw new Error('useConfirming() is only available inside <ConfirmFirst>');

  return confirming;
};

/** `first()`: true once this browser confirmed, asking when it has not in the last 10 minutes. */
export const useConfirmFirst = () => {
  const { owner, ask } = useConfirming();
  const client = useQueryClient();

  return () => {
    const known = client.getQueryData(orpc[owner].security.queryKey());

    return known?.confirm.done ? Promise.resolve(true) : ask();
  };
};

/**
 * A change to how the account is protected: made once this browser confirmed, and tried again
 * when the server says that ran out. Nothing happens when the person closes that dialog.
 */
export const useSecured = <I, O>(
  change: (input: I) => Promise<O>,
  { onDone, onError }: { onDone?: (output: O) => void; onError?: (error: Error) => void } = {},
) => {
  const { owner, ask } = useConfirming();
  const first = useConfirmFirst();
  const client = useQueryClient();

  const attempt = async (input: I) => {
    if (!(await first())) return null;

    try {
      return { output: await change(input) };
    } catch (error) {
      if (!isApiError(error, 'CONFIRM_FIRST')) throw error;

      return (await ask()) ? { output: await change(input) } : null;
    }
  };

  return useMutation({
    mutationFn: attempt,
    onSuccess: (done) => {
      if (!done) return;

      onDone?.(done.output);
      void client.invalidateQueries({ queryKey: orpc[owner].key() });
    },
    onError,
    // Secrets and recovery codes are not kept once shown.
    gcTime: 0,
  });
};
