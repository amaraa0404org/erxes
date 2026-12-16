import { orpc } from '@erxes/core-contract/client';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

/** The person's conversations, newest first. */
export const usePersonalThreads = () =>
  useQuery(orpc.personal.threads.queryOptions({ refetchInterval: 30000 }));

/** One conversation's messages; nothing for a new chat. */
export const usePersonalHistory = (id: string | null) =>
  useQuery(
    orpc.personal.history.queryOptions({
      input: id ? { id } : skipToken,
      retry: false,
      gcTime: 0,
      refetchInterval: 30000,
    }),
  );

/** Sends a message; the reply's conversation is cached and `onSent` gets its id. */
export const usePersonalSend = (onSent: (id: string) => void) => {
  const client = useQueryClient();

  return useMutation(
    orpc.personal.send.mutationOptions({
      onSuccess: (row) => {
        client.setQueryData(orpc.personal.history.queryKey({ input: { id: row.id } }), row);
        void client.invalidateQueries({ queryKey: orpc.personal.threads.key() });
        onSent(row.id);
      },
    }),
  );
};

/** Deletes a conversation and reads the list again. */
export const usePersonalRemove = (onRemoved: (id: string) => void) => {
  const client = useQueryClient();

  return useMutation(
    orpc.personal.remove.mutationOptions({
      onSuccess: (_, { id }) => {
        void client.invalidateQueries({ queryKey: orpc.personal.threads.key() });
        onRemoved(id);
      },
    }),
  );
};
