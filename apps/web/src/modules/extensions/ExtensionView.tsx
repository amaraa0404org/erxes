import type { ExtensionModule } from '@erxes/core-contract';
import { extensionFetch, messageOf, orpc } from '@erxes/core-contract/client';
import type { ExtensionProps } from '@erxes/extension';
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { loadExtensionComponent } from './extensionComponent';

const lazyComponent = (module: ExtensionModule) =>
  lazyNamed(async () => ({ Loaded: await loadExtensionComponent(module) }), 'Loaded');

const Unavailable = ({ error, resetErrorBoundary }: FallbackProps) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'extension' });

  return (
    <Alert variant="warning">
      <IconAlertTriangle />
      <Alert.Title>{t('unavailable')}</Alert.Title>
      <Alert.Description>
        <p>{messageOf(error)}</p>
        <Button variant="outline" size="sm" className="mt-2" onClick={resetErrorBoundary}>
          <IconRefresh />
          {t('retry')}
        </Button>
      </Alert.Description>
    </Alert>
  );
};

/**
 * A component an extension of this server adds. It loads on first render, reaches only its own
 * addresses in core, and one that fails to load or stops leaves the page around it as it is.
 */
export const ExtensionView = ({
  module,
  workspace,
  plugin,
  store,
}: {
  module: ExtensionModule;
  workspace: ExtensionProps['workspace'];
  plugin?: string | null;
  store?: ExtensionProps['store'];
}) => {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [Component, setComponent] = useState(() => lazyComponent(module));
  const [fetch] = useState(() => extensionFetch(module.extension));

  const planChanged = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.saas.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.plugins.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.auth.me.key() });
  };

  return (
    <ErrorBoundary
      FallbackComponent={Unavailable}
      onReset={() => setComponent(() => lazyComponent(module))}
    >
      <LoadingBoundary fallback={<Spinner area="lg" />}>
        <Component
          fetch={fetch}
          workspace={workspace}
          language={i18n.language}
          plugin={plugin}
          store={store}
          planChanged={planChanged}
        />
      </LoadingBoundary>
    </ErrorBoundary>
  );
};
