import { IconBuildingStore, IconLayoutGrid } from '@tabler/icons-react';
import { Button, buttonVariants, cn, Popover } from 'erxes-ui';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import type { NavApp } from './apps';
import { useCoreTabSide, useCoreTabVertical } from './coreTabSide';
import { LauncherButton } from './CoreTabControls';
import { CoreTabTooltip } from './CoreTabTooltip';

// Loaded when the switcher first opens: the top bar is in every page's shell.
const FavoritesList = lazyNamed(() => import('~/modules/favorites/FavoritesList'), 'FavoritesList');

const AppGroup = ({
  label,
  apps,
  activeId,
  onPoint,
  onSelect,
}: {
  label: string;
  apps: NavApp[];
  activeId?: string;
  onPoint: (path: string) => void;
  onSelect: (app: NavApp) => void;
}) =>
  apps.length ? (
    <section className="pt-1.5 first:pt-0">
      <h2 className="flex h-7 items-center px-2 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </h2>
      <div className="grid grid-cols-2 gap-1">
        {apps.map((app) => {
          const Icon = app.icon;
          const active = app.id === activeId;

          return (
            <Button
              key={app.id}
              type="button"
              variant="nav"
              aria-current={active ? 'page' : undefined}
              className="group/app h-10 min-w-0 justify-start"
              onPointerEnter={() => onPoint(app.path)}
              onClick={() => onSelect(app)}
            >
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground transition-colors group-hover/app:text-foreground',
                  active && 'bg-primary/15 text-primary-text group-hover/app:text-primary-text',
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="truncate">{app.label}</span>
            </Button>
          );
        })}
      </div>
    </section>
  ) : null;

/**
 * The app launcher: the member's favorites, then every app and plugin, grouped. With no tab
 * open (`showLabel`) a wide bar names it, so the empty bar says where to start.
 */
export const CoreTabAppSwitcher = ({
  apps,
  activeId,
  showLabel = false,
  onPoint,
  onSelect,
}: {
  apps: NavApp[];
  activeId?: string;
  showLabel?: boolean;
  /** The pointer reached the app at `path`. */
  onPoint: (path: string) => void;
  onSelect: (app: NavApp) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const [open, setOpen] = useState(false);
  const side = useCoreTabSide();
  const vertical = useCoreTabVertical();
  const labelled = showLabel && !vertical;

  const select = (app: NavApp) => {
    setOpen(false);
    onSelect(app);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <CoreTabTooltip label={t('open-app', 'Open app')}>
        <Popover.Trigger
          render={<LauncherButton labelled={labelled} aria-label={t('open-app', 'Open app')} />}
        >
          <IconLayoutGrid className="size-4" />
          {labelled && (
            <span aria-hidden className="hidden sm:inline">
              {t('open-app', 'Open app')}
            </span>
          )}
        </Popover.Trigger>
      </CoreTabTooltip>
      <Popover.Content align="start" side={side} sideOffset={8} variant="compact" className="w-84">
        <Suspense fallback={null}>
          <FavoritesList onOpen={() => setOpen(false)} />
        </Suspense>
        <AppGroup
          label={t('plugins', 'Plugins')}
          apps={apps.filter((app) => app.kind === 'plugin')}
          activeId={activeId}
          onPoint={onPoint}
          onSelect={select}
        />
        <AppGroup
          label={t('core-modules', 'Core modules')}
          apps={apps.filter((app) => app.kind === 'core')}
          activeId={activeId}
          onPoint={onPoint}
          onSelect={select}
        />
        <Link
          to={paths.marketplace.root}
          onClick={() => setOpen(false)}
          className={cn(buttonVariants({ variant: 'nav' }), 'mt-1.5 w-full justify-start')}
        >
          <IconBuildingStore />
          {t('marketplace')}
        </Link>
      </Popover.Content>
    </Popover>
  );
};
