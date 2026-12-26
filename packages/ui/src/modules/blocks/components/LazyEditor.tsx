import { type ComponentProps } from 'react';
import { lazyNamed, LoadingBoundary } from 'erxes-ui/utils/lazy-named';
import { cn } from 'erxes-ui/lib/utils';

const BlockNoteEditor = lazyNamed(() => import('./Editor'), 'Editor');

/**
 * The block editor, fetched the first time one renders. erxes-ui is one shared chunk that
 * every route loads, and BlockNote with ProseMirror is about a third of it.
 */
export const Editor = (props: ComponentProps<typeof BlockNoteEditor>) => (
  <LoadingBoundary
    fallback={
      <div className={cn('h-28 min-h-28 w-full min-w-0 rounded-md shadow-xs', props.className)} />
    }
  >
    <BlockNoteEditor {...props} />
  </LoadingBoundary>
);
