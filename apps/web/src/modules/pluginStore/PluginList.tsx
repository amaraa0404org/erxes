import type { Store, StorePlugin } from '@erxes/extension';
import { IconApps } from '@tabler/icons-react';
import { Badge, Button, buttonVariants, Collapsible, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

/** What the plugin may do. Open for someone else's before it is installed, and for new access. */
const Access = ({ item }: { item: StorePlugin }) => {
  const { access, sites, newSites, isPrivate, installed } = item;
  const { t } = useTranslation('marketplace');

  if (!access.length && !sites.length) return null;

  return (
    <Collapsible
      defaultOpen={
        (isPrivate && !installed) || newSites.length > 0 || access.some(({ isNew }) => isNew)
      }
    >
      <Collapsible.Trigger>
        <span className="flex items-center gap-2 text-sm font-medium">
          <Collapsible.TriggerIcon className="size-3" />
          {t('access')}
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
          {access.map(({ scope, label, isNew }) => (
            <li key={scope} className={isNew ? 'text-warning-text' : ''}>
              {label}
              {isNew && ` ${t('new-scope')}`}
            </li>
          ))}
          {sites.map((site) => (
            <li key={site} className={newSites.includes(site) ? 'text-warning-text' : ''}>
              {t('sends-to', { site })}
              {newSites.includes(site) && ` ${t('new-scope')}`}
            </li>
          ))}
        </ul>
      </Collapsible.Panel>
    </Collapsible>
  );
};

const Actions = ({ item, store }: { item: StorePlugin; store: Store }) => {
  const { t } = useTranslation('marketplace');
  const { name, installed, needsApproval, opens } = item;

  return (
    <div className="flex shrink-0 gap-2">
      {store.manages && installed && (
        <Button
          size="sm"
          variant="ghost"
          disabled={store.changing}
          onClick={() => store.uninstall(name)}
        >
          {t('uninstall')}
        </Button>
      )}
      {store.manages && (!installed || needsApproval) && (
        <Button size="sm" disabled={store.changing} onClick={() => store.install(name)}>
          {installed ? t('approve') : t('install')}
        </Button>
      )}
      {opens && (
        <Link to={opens} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
          {t('open')}
        </Link>
      )}
    </div>
  );
};

const Row = ({ item, store }: { item: StorePlugin; store: Store }) => {
  const { t } = useTranslation('marketplace');
  const { title, description, icon: Icon, installed, problem } = item;

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{title}</h2>
            {installed && <Badge variant="success">{t('installed')}</Badge>}
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
          {problem && <p className="text-sm text-destructive-text">{problem}</p>}
        </div>
        <Actions item={item} store={store} />
      </div>
      <Access item={item} />
    </li>
  );
};

/** The plugins of a server without a store of its own, to install and remove. */
export const PluginList = ({ store }: { store: Store }) => {
  const { t } = useTranslation('marketplace');

  if (!store.plugins.length) {
    return (
      <Empty>
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconApps />
          </Empty.Media>
          <Empty.Title>{t('empty')}</Empty.Title>
        </Empty.Header>
      </Empty>
    );
  }

  return (
    <ul className="divide-y rounded-lg border">
      {store.plugins.map((item) => (
        <Row key={item.name} item={item} store={store} />
      ))}
    </ul>
  );
};
