import { LoadingBoundary } from 'erxes-ui';
import { usePageSettled } from '~/lib/pageSettled';
import { PluginBoundary } from './PluginBoundary';
import { AFTER_THE_PAGE, usePlugins } from './usePlugins';

/**
 * The `floatingWidget` of each plugin the member may use, mounted once beside the app shell so
 * it stays across navigation: a softphone keeps its call while the member moves between pages.
 * They sit in the bottom-right corner above the page and take no room from it; a crashed one
 * shows its failure there. Once the first page is there, it loads the plugins that have one, and
 * those whose manifest doesn't tell what they have.
 */
export const PluginFloatingWidgets = () => {
  const settled = usePageSettled();
  const { plugins } = usePlugins(settled ? AFTER_THE_PAGE : undefined);

  const widgets = plugins.flatMap(({ remote, config }) =>
    config.floatingWidget ? [{ remote, name: config.name, Widget: config.floatingWidget }] : [],
  );

  if (!widgets.length) return null;

  return (
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2 [&>[role=alert]]:rounded-md [&>[role=alert]]:border [&>[role=alert]]:bg-background [&>[role=alert]]:p-3 [&>[role=alert]]:shadow-md">
      {widgets.map(({ remote, name, Widget }) => (
        <PluginBoundary key={remote} name={name} compact>
          <LoadingBoundary fallback={null}>
            <Widget />
          </LoadingBoundary>
        </PluginBoundary>
      ))}
    </div>
  );
};
