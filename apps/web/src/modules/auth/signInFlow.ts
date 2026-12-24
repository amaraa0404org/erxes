import type { SignUpTicket } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { nextPage } from '~/lib/nextPage';
import { paths } from '~/lib/paths';
import { routerPathname } from '~/modules/workspaces/workspaces';

/** Pages that are done once somebody is signed in: they go on to the app. */
const SIGNED_OUT_PAGES = new Set<string>([
  paths.register,
  paths.forgotPassword,
  paths.resetPassword,
]);

/** Where the person was going: `?next=`, or this very page. */
const destination = () =>
  nextPage() ??
  (SIGNED_OUT_PAGES.has(routerPathname())
    ? paths.home
    : `${window.location.pathname}${window.location.search}`);

/** Goes on as the person who just signed in: a fresh page, nothing kept from before. */
export const enterAsPerson = () => window.location.replace(destination());

/** Leaves for another service's sign-in page, to come back where the person was going. */
export const leaveToSignIn = (address: string) => {
  const url = new URL(address, window.location.origin);

  url.searchParams.set('next', destination());
  window.location.assign(`${url.pathname}${url.search}`);
};

export const methodAddress = (id: string) => `/core/v1/sign-in/${encodeURIComponent(id)}`;

/** What signing in still needs from the person. */
export type SignInStep =
  | { at: 'start' }
  /** Type the code emailed to `email`. `proof` keeps the password they typed before it. */
  | { at: 'code'; email: string; proof?: string }
  /** Their email is proved and has no account yet. */
  | { at: 'profile'; ticket: string; email: string; fullName: string | null }
  | { at: 'second'; challenge: string };

const START: SignInStep = { at: 'start' };

type Answer =
  | { personal: true }
  | { challenge: string }
  | { confirmEmail: true; proof: string }
  | { redirect: string }
  | SignUpTicket;

/** The step an answer to signing in leads to; null when the page is being left. */
const stepAfter = (answer: Answer, email: string, enter: () => void): SignInStep | null => {
  if ('ticket' in answer) {
    return { at: 'profile', ...answer };
  }

  if ('challenge' in answer) return { at: 'second', challenge: answer.challenge };

  if ('proof' in answer) return { at: 'code', email, proof: answer.proof };

  if ('redirect' in answer) leaveToSignIn(answer.redirect);
  else enter();

  return null;
};

/**
 * What another service's sign-in brought back after `#`: a new person's ticket, or the challenge
 * of their second step. Read once, and taken out of the address.
 */
const readArrival = () => {
  const given = new URLSearchParams(window.location.hash.slice(1));

  return { ticket: given.get('ticket'), challenge: given.get('challenge') };
};

/** The steps of signing in or up as a person, from what they arrived with. */
export const useSignInSteps = (enter: () => void = enterAsPerson) => {
  const [arrival] = useState(readArrival);

  const [step, setStep] = useState<SignInStep>(() =>
    arrival.challenge ? { at: 'second', challenge: arrival.challenge } : START,
  );

  const ticket = useMutation(
    orpc.personal.ticket.mutationOptions({
      onSuccess: (person) => setStep({ at: 'profile', ...person }),
    }),
  );

  const { mutate: openTicket } = ticket;

  useEffect(() => {
    if (!arrival.ticket && !arrival.challenge) return;

    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    );

    if (arrival.ticket) openTicket({ ticket: arrival.ticket });
  }, [arrival, openTicket]);

  return {
    step,
    opening: Boolean(arrival.ticket) && (ticket.isIdle || ticket.isPending),
    arrivalError: ticket.error,
    restart: () => setStep(START),
    toCode: (email: string) => setStep({ at: 'code', email }),
    openTicket: (given: string) => openTicket({ ticket: given }),
    enter,
    follow: (answer: Answer, email: string) => {
      const next = stepAfter(answer, email, enter);

      if (next) setStep(next);
    },
  };
};

export type SignInSteps = ReturnType<typeof useSignInSteps>;
