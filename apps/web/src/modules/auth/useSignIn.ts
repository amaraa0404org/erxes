import { useMutation } from '@tanstack/react-query';
import { orpc, workspaceOrgId } from '@erxes/core-contract/client';
import { useSignedIn } from './session';

/** The organisations a password opens (CORE_MULTI_ORG): `auth.signIn`'s `organizationRequired`. */
export interface OrganizationChoice {
  email: string;
  password: string;
  organizations: { id: string; name: string }[];
}

/**
 * `auth.signIn` and where its answer leads: the app, two-step sign-in's code, or the organisations
 * the password opens. A page under `/o/<orgId>/` has named its organisation, so when it is among
 * them the sign-in goes on there without asking.
 */
export const useSignIn = ({
  onChallenge,
  onChoose,
  onError,
}: {
  onChallenge: (challenge: string) => void;
  onChoose: (choice: OrganizationChoice) => void;
  onError?: (error: unknown) => void;
}) => {
  const signedIn = useSignedIn();
  const signIn = useMutation(orpc.auth.signIn.mutationOptions({ onError }));

  const submit = (variables: Parameters<typeof signIn.mutate>[0]) =>
    signIn.mutate(variables, {
      onSuccess: (result) => {
        if ('personal' in result) {
          window.location.reload();

          return;
        }

        if ('challenge' in result) {
          onChallenge(result.challenge);

          return;
        }

        if ('user' in result) {
          signedIn(result);

          return;
        }

        const { email, password } = variables;
        const { organizations } = result;
        const here = organizations.find(({ id }) => id === workspaceOrgId);

        if (here) submit({ email, password, organizationId: here.id });
        else onChoose({ email, password, organizations });
      },
    });

  return { signIn, submit };
};
