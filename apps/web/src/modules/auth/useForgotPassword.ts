import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { pageOrganization } from '~/modules/workspaces/workspaces';
import { useEmailCode } from './EmailStep';
import type { SignInSteps } from './signInFlow';

/**
 * Past a forgotten password: a code to type with the new one, or a link that sets it where members
 * have a password of their own. The answer is the same whether or not the email has an account.
 */
export const useForgotPassword = (steps: SignInSteps, emailCode: boolean) => {
  const code = useEmailCode(steps.toNewPassword);

  const link = useMutation(
    orpc.auth.requestPasswordReset.mutationOptions({
      onSuccess: (_, { email }) => steps.toLink(email),
    }),
  );

  return {
    pending: code.isPending || link.isPending,
    error: code.error ?? link.error,
    send: (email: string) =>
      emailCode ? code.mutate({ email }) : link.mutate({ email, ...pageOrganization() }),
  };
};
