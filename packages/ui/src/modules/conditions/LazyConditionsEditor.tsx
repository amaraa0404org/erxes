import { type ComponentProps } from 'react';
import { lazyNamed, LoadingBoundary } from 'erxes-ui/utils/lazy-named';

const Editor = lazyNamed(() => import('./ConditionsEditor'), 'ConditionsEditor');

/**
 * Edits a condition group of rules, for automations and advanced filters.
 * It is fetched the first time one renders: erxes-ui is one shared chunk every route loads,
 * and only automations and a list's advanced filter edit conditions.
 */
export const ConditionsEditor = (props: ComponentProps<typeof Editor>) => (
  <LoadingBoundary>
    <Editor {...props} />
  </LoadingBoundary>
);
