import { lazyNamed, LoadingBoundary } from 'erxes-ui';
import { i18n } from '~/i18n';
import { useSession } from '~/modules/auth/session';
import { useCurrentCall, useLiveCalls } from './liveCalls';

// Loaded with chat's words when the first call comes.
const CallWindow = lazyNamed(async () => {
  const [window] = await Promise.all([import('./CallWindow'), i18n.loadNamespaces('chat')]);

  return window;
}, 'CallWindow');

const IncomingCall = lazyNamed(async () => {
  const [incoming] = await Promise.all([import('./IncomingCall'), i18n.loadNamespaces('chat')]);

  return incoming;
}, 'IncomingCall');

/** Over every page: a call ringing for the member, and the window of the one they are in. */
export const CallHost = () => {
  const { user } = useSession();
  const live = useLiveCalls().data?.data ?? [];
  const current = useCurrentCall();

  const ringing = live.find(
    (call) =>
      call.id !== current?.call.id &&
      call.people.some((person) => person.id === user.id && person.state === 'ringing'),
  );

  return (
    <>
      <LoadingBoundary fallback={null}>
        {current && (
          <CallWindow
            key={current.call.id}
            current={current}
            live={live.find((call) => call.id === current.call.id)}
          />
        )}
      </LoadingBoundary>
      <LoadingBoundary fallback={null}>
        {ringing && <IncomingCall key={ringing.id} call={ringing} />}
      </LoadingBoundary>
    </>
  );
};
