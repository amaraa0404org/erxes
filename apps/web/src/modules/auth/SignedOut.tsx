import { lazyNamed } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { Navigate, useLocation } from 'react-router-dom';
import { FullScreenError, FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { LANDING } from '~/lib/landing';
import { signInAddress } from '~/lib/nextPage';
import { paths } from '~/lib/paths';
import {
  organizationOf,
  routerBasename,
  useWorkspacesQuery,
} from '~/modules/workspaces/workspaces';
import { useSetupStatus, useWorkspaceName } from './session';
import { arrivedChallenge } from './signInFlow';

const SignInPage = lazyNamed(() => import('./SignInPage'), 'SignInPage');
const SignInHandover = lazyNamed(() => import('./SignInElsewhere'), 'SignInHandover');
const WorkspaceSignIn = lazyNamed(() => import('./WorkspaceSignIn'), 'WorkspaceSignIn');
const SetupPage = lazyNamed(() => import('./SetupPage'), 'SetupPage');

/**
 * Signed out: create the first organisation on a new installation, else sign in. A workspace whose
 * members have passwords of their own signs them in right on the page they asked for; everybody
 * else comes in by the one sign-in page.
 */
export const SignedOut = () => {
  const setup = useSetupStatus(true);
  const workspace = useWorkspaceName(setup.data);
  const { pathname, search, hash } = useLocation();
  const [plugin] = useQueryState('provider');

  if (setup.isError) {
    return <FullScreenError error={setup.error} onRetry={() => void setup.refetch()} />;
  }

  if (setup.isPending || workspace.isPending) return <FullScreenSpinner />;

  if (setup.data.required) return <SetupPage />;

  if (workspace.name !== null && !plugin)
    return <WorkspaceSignIn setup={setup.data} name={workspace.name} />;

  // Sign-in is outside every organisation: under `/o/<orgId>/` the router doesn't reach it.
  if (routerBasename)
    return <LoadPage href={signInAddress(`${routerBasename}${pathname}${search}${hash}`)} />;

  if (pathname !== paths.signIn)
    return <Navigate to={signInAddress(`${pathname}${search}`)} replace />;

  // A second step that another service's sign-in brought back is finished here.
  if (setup.data.signInPage && !arrivedChallenge())
    return <SignInHandover start={setup.data.signInPage} />;

  return <SignInPage setup={setup.data} />;
};

/**
 * On sign-in, signed in: on to the page they were going to, which a workspace or core may hold.
 * One of a workspace they aren't signed in to, as members of another alone, asks them to.
 */
export const GoOn = ({ next }: { next: string }) => {
  const workspaces = useWorkspacesQuery();
  const orgId = organizationOf(next);

  if (orgId !== null && workspaces.isPending) return <FullScreenSpinner />;

  const { scoped, personal, organizations = [] } = workspaces.data ?? {};

  if (orgId !== null && scoped && !personal && !organizations.some((one) => one.orgId === orgId))
    return <SignedOut />;

  return /^\/(?:o|core)\//.test(next) ? (
    <LoadPage href={next} />
  ) : (
    <Navigate to={next} state={LANDING} replace />
  );
};
