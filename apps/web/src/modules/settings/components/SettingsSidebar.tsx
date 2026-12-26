import { IconApps, IconArrowUpRight, IconX } from '@tabler/icons-react';
import { NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useHref, useLocation, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { usePluginSettingsLinks } from '~/modules/plugins/pluginSettingsLinks';
import { UNTOLD_PLUGINS } from '~/modules/plugins/usePlugins';
import { isUnder, useOpenSettingsPage, useSettingsGroups } from './settingsMenu';
import { settingsReturnTo } from './settingsReturn';

const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <Sidebar.Group variant="compact">
    <Sidebar.GroupLabel>{name}</Sidebar.GroupLabel>
    <Sidebar.GroupContent>
      <Sidebar.Menu>{children}</Sidebar.Menu>
    </Sidebar.GroupContent>
  </Sidebar.Group>
);

/** Keeps the link that leads to `address`, or to a page above it, in sight. */
const useItemInView = (address: string) => {
  const content = useRef<HTMLDivElement>(null);
  // As the links write it, under the workspace's own address where there is one.
  const href = useHref(address);

  useEffect(() => {
    const links = content.current?.querySelectorAll('a') ?? [];

    [...links]
      .find((link) => isUnder(href.split('?')[0] ?? href, link.pathname))
      ?.scrollIntoView({ block: 'nearest' });
  }, [href]);

  return content;
};

/** Closes settings, however many were opened: to where they were opened from, else home. */
const ExitButton = () => {
  const navigate = useNavigate();
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });

  return (
    <Sidebar.Header variant="sticky">
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton onClick={() => void navigate(settingsReturnTo())}>
            <IconX />
            <span>{t('exit-settings')}</span>
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Header>
  );
};

/** The installed plugins' own settings pages; an arrow marks those outside Settings. */
const PluginLinks = () => {
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });
  const links = usePluginSettingsLinks(UNTOLD_PLUGINS);

  if (!links.length) return null;

  return (
    <Group name={t('plugin-settings')}>
      {links.map((link) => (
        <NavigationMenuLinkItem
          key={link.remote}
          to={link.to}
          name={link.name}
          icon={link.icon ?? IconApps}
        >
          {!link.to.startsWith(paths.settings.root) && (
            <IconArrowUpRight className="ml-auto text-muted-foreground" />
          )}
        </NavigationMenuLinkItem>
      ))}
    </Group>
  );
};

/** The way back, core's settings by what they are about, then the plugins'. */
export const SettingsSidebar = () => {
  const groups = useSettingsGroups();
  const { pathname } = useLocation();
  const open = useOpenSettingsPage();
  const content = useItemInView(open?.to ?? pathname);

  return (
    <>
      <ExitButton />
      <Sidebar.Content ref={content}>
        {groups.map(({ key, name, pages }) => (
          <Group key={key} name={name}>
            {pages.map((page) => (
              <NavigationMenuLinkItem
                key={page.key}
                to={page.to}
                name={page.name}
                icon={page.icon}
                isActive={page.key === open?.key}
              />
            ))}
          </Group>
        ))}
        <PluginLinks />
      </Sidebar.Content>
    </>
  );
};
