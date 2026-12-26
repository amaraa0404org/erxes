import { isApiError, messageOf, orpc } from '@erxes/core-contract/client';
import type { PasskeyQuestion } from '@erxes/core-contract';
import {
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { isCancelled, usePasskeysWork } from '~/modules/passkeys/passkeys';
import { UsePasskey } from '~/modules/passkeys/UsePasskey';
import type { SignInSteps } from './signInFlow';
import { useAuthWords } from './useAuthWords';

/** A question holds for 5 minutes. */
const RENEW_MS = 4 * 60_000;

/** Lets the browser offer its passkeys in the email box, until the page leaves or asks anew. */
const useOffer = (
  question: PasskeyQuestion | undefined,
  onAnswer: (input: Parameters<typeof orpc.personal.signInWithPasskey.call>[0]) => void,
) => {
  useEffect(() => {
    if (!question) return;

    let isOver = false;

    const offer = async () => {
      if (!(await browserSupportsWebAuthnAutofill()) || isOver) return;

      const answer = await startAuthentication({
        optionsJSON: question.options,
        useBrowserAutofill: true,
      }).catch(() => null);

      if (answer && !isOver) onAnswer({ challenge: question.challenge, answer });
    };

    void offer();

    return () => {
      isOver = true;
      WebAuthnAbortService.cancelCeremony();
    };
  }, [question, onAnswer]);
};

const useProblem = () => {
  const { t } = useAuthWords();

  return (error: Error) => {
    if (isApiError(error, 'WRONG_PASSKEY')) return t('wrong-passkey');

    return isApiError(error, 'TOO_MANY_REQUESTS') ? messageOf(error) : t('sign-in-problem');
  };
};

const PasskeyButton = ({ steps }: { steps: SignInSteps }) => {
  const { t } = useAuthWords();
  const problem = useProblem();
  const [asking, setAsking] = useState(false);

  // A new question would take away the window the device shows for this one.
  const start = useQuery(
    orpc.personal.passkeyStart.queryOptions({
      staleTime: RENEW_MS,
      refetchInterval: !asking && RENEW_MS,
      refetchOnWindowFocus: !asking,
      retry: false,
      gcTime: 0,
    }),
  );

  const signIn = useMutation(
    orpc.personal.signInWithPasskey.mutationOptions({
      onSuccess: steps.follow,
      // It was answered: the next try needs another.
      onError: () => void start.refetch(),
    }),
  );

  useOffer(start.data, signIn.mutate);

  const press = useMutation({
    mutationFn: async () => {
      const { data, error } = start.isStale ? await start.refetch() : start;

      if (!data) throw error ?? new Error('no question for the passkey');

      return {
        challenge: data.challenge,
        answer: await startAuthentication({ optionsJSON: data.options }),
      };
    },
    onMutate: () => {
      signIn.reset();
      setAsking(true);
    },
    onSuccess: (input) => signIn.mutate(input),
    // They closed their device's window: with another question the email box offers again.
    onError: () => void start.refetch(),
    onSettled: () => setAsking(false),
  });

  const error = signIn.error ?? (isCancelled(press.error) ? null : press.error);

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="ghost"
        size="xl"
        className="w-full"
        pending={press.isPending || signIn.isPending || signIn.isSuccess}
        onClick={() => press.mutate()}
      >
        <UsePasskey passkey={t('use-passkey')} securityKey={t('use-security-key')} />
      </Button>
      {error && (
        <p role="alert" className="text-center text-sm text-destructive-text">
          {problem(error)}
        </p>
      )}
    </div>
  );
};

/** Signs in with a passkey: picked in the email box, where the browser offers it, or from here. */
export const PasskeySignIn = ({ steps }: { steps: SignInSteps }) =>
  usePasskeysWork() ? <PasskeyButton steps={steps} /> : null;
