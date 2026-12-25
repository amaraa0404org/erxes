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
  /** Type the code emailed to `email`. */
  | { at: 'code'; email: string }
  | { at: 'second'; challenge: string };

const START: SignInStep = { at: 'start' };

type Answer = { personal: true } | { challenge: string } | { redirect: string };

/** The challenge of a second step that another service's sign-in brought back after `#`. */
const arrivedChallenge = () => new URLSearchParams(window.location.hash.slice(1)).get('challenge');

/** The steps of signing in or up as a person, from what they arrived with. */
export const useSignInSteps = () => {
  const [arrived] = useState(arrivedChallenge);

  const [step, setStep] = useState<SignInStep>(
    arrived ? { at: 'second', challenge: arrived } : START,
  );

  useEffect(() => {
    if (!arrived) return;

    // Read once, and taken out of the address.
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    );
  }, [arrived]);

  return {
    step,
    restart: () => setStep(START),
    toCode: (email: string) => setStep({ at: 'code', email }),
    follow: (answer: Answer) => {
      if ('challenge' in answer) setStep({ at: 'second', challenge: answer.challenge });
      else if ('redirect' in answer) leaveToSignIn(answer.redirect);
      else enterAsPerson();
    },
  };
};

export type SignInSteps = ReturnType<typeof useSignInSteps>;
