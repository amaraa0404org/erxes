import { pluginTitle, useInstalledPlugins } from '~/modules/products/useCatalogContext';
import type { LeadRecord } from './useLeads';
import { useLeadsT } from './i18n';

/**
 * Where someone came from, in words: the app that added them by its title ("Ecommerce"), a
 * member or an import, or a source a caller named, as written.
 */
export const useSourceName = ({
  source,
  sourceDetails,
}: Pick<LeadRecord, 'source' | 'sourceDetails'>) => {
  const t = useLeadsT();
  const { plugins } = useInstalledPlugins();

  if (source === 'plugin') {
    return sourceDetails.plugin ? pluginTitle(plugins, sourceDetails.plugin) : t('source-plugin');
  }

  if (source === 'manual') return t('source-manual');

  if (source === 'import') return t('source-import');

  return source;
};
