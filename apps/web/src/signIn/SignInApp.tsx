import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { QueryClientProvider, skipToken, useQuery } from '@tanstack/react-query';
import { Button, Toaster } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { Suspense, useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { CrashBoundary } from '~/components/CrashBoundary';
import { FullScreenError, FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { i18n } from '~/i18n';
import { lazyNamed } from '~/lib/lazyNamed';
import { nextPageQuery } from '~/lib/nextPage';
import { queryClient } from '~/lib/queryClient';
import { ThemeEffect } from '~/modules/app/ThemeEffect';
import { AuthShell } from '~/modules/auth/components/AuthParts';
import { IntroducePage } from '~/modules/auth/IntroducePage';
import { type Invitation, JoinAs, SignInToJoin } from '~/modules/auth/Invitation';
import { ProblemLine } from '~/modules/auth/ProblemLine';
import { isSignedOut, useSetupStatus } from '~/modules/auth/session';
import { SignInPage } from '~/modules/auth/SignInPage';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { CONFIRM, HOME, hintOf, joinAddress, requestWith, SECURITY } from './request';

const SecurityScreen = lazyNamed(() => import('./SecurityScreen'), 'SecurityScreen');

const ConfirmScreen = lazyNamed(() => import('./ConfirmScreen'), 'ConfirmScreen');

/** Where the person goes on to; a language they pick here goes along. */
const useNext = () => {
  const { i18n: words } = useAuthWords();
  const [next, setNext] = useQueryState('next', nextPageQuery.next);
  const spoken = requestWith(next, { ui_locales: words.language });

  useEffect(() => {
    if (spoken !== next) void setNext(spoken, { history: 'replace' });
  }, [spoken, next, setNext]);

  return next;
};

/** A site sent them here with a request this server doesn't answer. */
const BrokenLink = () => {
  const { t } = useAuthWords();

  return (
    <AuthShell title={t('link-broken', "This link doesn't work")}>
      <Button size="xl" onClick={() => window.location.assign(HOME)}>
        {t('open-erxes', 'Open erxes')}
      </Button>
    </AuthShell>
  );
};

/** Signed in: what is still missing before they go on. */
const SignedInScreen = ({
  person,
  invitation,
  next,
  broken,
}: {
  person: PersonalIdentity;
  invitation: Invitation | null;
  next: string | null;
  broken: boolean;
}) => {
  // They just signed up with an emailed code: it knows no name.
  if (!person.fullName) return <IntroducePage person={person} />;

  if (invitation) {
    const join = {
      pending: false,
      error: null,
      start: () => window.location.assign(joinAddress()),
    };

    return <JoinAs person={person} invitation={invitation} join={join} />;
  }

  return broken ? <BrokenLink /> : <LoadPage href={next ?? HOME} />;
};

const SignInScreen = () => {
  const { t } = useAuthWords();
  const next = useNext();
  const [problem] = useQueryState('problem');
  const hint = hintOf(next);
  const setup = useSetupStatus(true);
  const me = useQuery(orpc.personal.get.queryOptions({ retry: false }));

  const request = useQuery(
    orpc.auth.signInRequest.queryOptions({ input: hint ? { hint } : skipToken, retry: false }),
  );

  if (setup.isPending || me.isPending || (hint && request.isPending)) return <FullScreenSpinner />;

  if (setup.isError)
    return <FullScreenError error={setup.error} onRetry={() => void setup.refetch()} />;

  if (me.isError && !isSignedOut(me.error))
    return <FullScreenError error={me.error} onRetry={() => void me.refetch()} />;

  if (request.isError)
    return <FullScreenError error={request.error} onRetry={() => void request.refetch()} />;

  const invitation = request.data?.invitation ?? null;

  if (me.data) {
    return (
      <SignedInScreen
        person={me.data}
        invitation={invitation}
        next={next}
        broken={problem !== null}
      />
    );
  }

  if (invitation) return <SignInToJoin setup={setup.data} invitation={invitation} />;

  return (
    <SignInPage
      setup={setup.data}
      links={request.data?.providers}
      // Never what the address says: anybody can write one.
      problem={
        problem !== null && (
          <ProblemLine>
            {problem === 'link'
              ? t('link-broken', "This link doesn't work")
              : t('sign-in-problem', "Signing in didn't work. Try again.")}
          </ProblemLine>
        )
      }
    />
  );
};

const Screen = () => {
  const { pathname } = useLocation();

  // For somebody signed in; every other address signs them in.
  if (pathname !== SECURITY && pathname !== CONFIRM) return <SignInScreen />;

  return (
    <Suspense fallback={<FullScreenSpinner />}>
      {pathname === SECURITY ? <SecurityScreen /> : <ConfirmScreen />}
    </Suspense>
  );
};

/**
 * The pages of a sign-in server at its own address: erxes's sign-in, and the person's Password &
 * security, without erxes.
 */
export const SignInApp = () => (
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18n}>
      <BrowserRouter>
        <NuqsAdapter defaultOptions={{ shallow: false, history: 'push' }}>
          <Toaster />
          <ThemeEffect />
          <CrashBoundary scope="app">
            <Screen />
          </CrashBoundary>
        </NuqsAdapter>
      </BrowserRouter>
    </I18nextProvider>
  </QueryClientProvider>
);
