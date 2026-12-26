import { lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { type ComponentType } from 'react';

/**
 * A record view the side panel loads the first time one opens. The panel is in every page's
 * shell, and records' views bring their tabs, forms and timelines with them.
 */
export const lazyPanelView = <P extends object>(load: () => Promise<ComponentType<P>>) => {
  const View = lazyNamed(async () => ({ Loaded: await load() }), 'Loaded');

  const LazyPanelView = (props: P) => (
    <LoadingBoundary fallback={<Spinner area="lg" />}>
      <View {...props} />
    </LoadingBoundary>
  );

  return LazyPanelView;
};
