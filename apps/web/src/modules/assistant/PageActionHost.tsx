import { useState } from 'react';
import { lazyNamed, LoadingBoundary } from 'erxes-ui';
import { usePendingPageAction } from './pageActionQueue';

const PageActions = lazyNamed(() => import('./PageActions'), 'PageActions');

/** Loads the page action runner with the first action the assistant asks for. */
export const PageActionHost = () => {
  const pending = usePendingPageAction();
  const [armed, setArmed] = useState(false);

  if (pending && !armed) setArmed(true);

  return armed ? (
    <LoadingBoundary>
      <PageActions />
    </LoadingBoundary>
  ) : null;
};
