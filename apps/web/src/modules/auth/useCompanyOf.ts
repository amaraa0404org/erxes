import { orpc } from '@erxes/core-contract/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isEmail } from './emailAddress';

const FRESH_MS = 60_000;

/**
 * Where the email being typed signs in, when its company decides that: asked once the person leaves
 * the field, and again before their password is. A server that can't say leaves it to the password.
 */
export const useCompanyOf = (typed: string, byEmail: boolean) => {
  const client = useQueryClient();
  const [left, setLeft] = useState('');

  const email = typed.trim();
  const asks = byEmail && isEmail(email);

  const options = orpc.auth.signInAt.queryOptions({
    input: { email },
    staleTime: FRESH_MS,
    retry: false,
  });

  const { data } = useQuery({ ...options, enabled: asks && left === email });

  return {
    redirect: data?.redirect ?? null,
    leave: () => setLeft(email),
    ask: async () => {
      if (!asks) return null;

      const answer = await client.query(options).catch(() => null);

      return answer?.redirect ?? null;
    },
  };
};
