import type { ExtensionModule } from '@erxes/core-contract';
import { extensionFetch, messageOf, orpc } from '@erxes/core-contract/client';
import { orgOfPath, ownPage } from '@erxes/core-contract/workspacePaths';
import type { ExtensionProps } from '@erxes/extension';
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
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

const Nothing = () => null;

/**
 * A component an extension of this server adds. It loads on first render, reaches only its own
 * addresses in core, and one that fails to load or stops leaves the page around it as it is: with `silentError`, as in
 * the top bar, nothing takes its place.
 */
export const ExtensionView = ({
  module,
  workspace,
  plugin,
  store,
  placement,
  fallback = <Spinner area="lg" />,
  silentError = false,
}: {
  module: ExtensionModule;
  workspace: ExtensionProps['workspace'];
  plugin?: string | null;
  store?: ExtensionProps['store'];
  placement?: ExtensionProps['placement'];
  fallback?: ReactNode;
  silentError?: boolean;
}) => {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [Component, setComponent] = useState(() => lazyComponent(module));
  const [fetch] = useState(() => extensionFetch(module.extension));

  const planChanged = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.saas.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.plugins.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.auth.me.key() });
  };

  // The router adds the workspace's `/o/<orgId>`, so a path that names one is not for it.
  const openPage = (path: string) => {
    const page = ownPage(path);

    if (page && !orgOfPath(page)) void navigate(page);
  };

  return (
    <ErrorBoundary
      FallbackComponent={silentError ? Nothing : Unavailable}
      onReset={() => setComponent(() => lazyComponent(module))}
    >
      <LoadingBoundary fallback={fallback}>
        <Component
          fetch={fetch}
          workspace={workspace}
          language={i18n.language}
          plugin={plugin}
          store={store}
          placement={placement}
          onNavigate={openPage}
          planChanged={planChanged}
        />
      </LoadingBoundary>
    </ErrorBoundary>
  );
};
