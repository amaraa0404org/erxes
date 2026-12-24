import { Spinner } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { Suspense, useState } from 'react';
import { CrashBoundary } from '~/components/CrashBoundary';
import { lazyNamed } from '~/lib/lazyNamed';
import { useCan } from '~/modules/auth/session';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { assistantOpenState, assistantTuckedState } from './assistantState';
import { PageActionHost } from './PageActionHost';
import { pickingState } from './pickerSession';
import { useOnAssistantPage } from './useOnAssistantPage';

const AssistantPanel = lazyNamed(() => import('./AssistantPanel'), 'AssistantPanel');

const PersonalAssistantPanel = lazyNamed(
  () => import('./PersonalAssistantPanel'),
  'PersonalAssistantPanel',
);

/**
 * The floating assistant, loaded the first time it opens. With linked organisations it is the
 * person's own assistant; alone, the organisation's.
 */
export const AssistantHost = () => {
  const onAssistantPage = useOnAssistantPage();
  const tucked = useAtomValue(assistantTuckedState);
  const personal = useWorkspaces()?.personal === true;
  const onPage = onAssistantPage && !personal;
  const picking = useAtomValue(pickingState) !== null;
  const open = useAtomValue(assistantOpenState) && !onPage && !tucked && !picking;
  const allowed = useCan()('assistant.chat') || personal;
  const [loaded, setLoaded] = useState(open);

  if (open && !loaded) setLoaded(true);

  if (!allowed) return null;

  const actions = personal ? null : <PageActionHost />;

  if (!loaded) return actions;

  return (
    <CrashBoundary scope="page">
      {actions}
      <Suspense
        fallback={
          open && (
            <div className="absolute top-12 right-2 bottom-2 z-30 flex w-md items-center justify-center rounded-xl border bg-background shadow-xl max-md:hidden">
              <Spinner />
            </div>
          )
        }
      >
        {personal ? <PersonalAssistantPanel open={open} /> : <AssistantPanel open={open} />}
      </Suspense>
    </CrashBoundary>
  );
};
