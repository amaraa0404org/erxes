import { IconApps, IconArrowUpRight, IconChevronLeft } from '@tabler/icons-react';
import { NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { usePluginSettingsLinks } from '~/modules/plugins/pluginSettingsLinks';
import { useSettingsGroups } from './settingsGroups';
import { settingsReturnTo } from './settingsReturn';

const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <Sidebar.Group variant="compact">
    <Sidebar.GroupLabel>{name}</Sidebar.GroupLabel>
    <Sidebar.GroupContent>
      <Sidebar.Menu>{children}</Sidebar.Menu>
    </Sidebar.GroupContent>
  </Sidebar.Group>
);

const useActiveItemInView = () => {
  const { pathname } = useLocation();
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const links = content.current?.querySelectorAll('a') ?? [];

    const active = [...links].find(
      (link) => pathname === link.pathname || pathname.startsWith(`${link.pathname}/`),
    );

    active?.scrollIntoView({ block: 'nearest' });
  }, [pathname]);

  return content;
};

/** Back to where settings were opened from; opened directly, it goes home. */
const ExitButton = () => {
  const navigate = useNavigate();
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });

  return (
    <Sidebar.Header variant="sticky">
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton onClick={() => void navigate(settingsReturnTo())}>
            <IconChevronLeft />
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
  const links = usePluginSettingsLinks();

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
  const content = useActiveItemInView();

  return (
    <>
      <ExitButton />
      <Sidebar.Content ref={content}>
        {groups.map(({ key, name, links }) => (
          <Group key={key} name={name}>
            {links.map((link) => (
              <NavigationMenuLinkItem
                key={link.to}
                to={link.to}
                name={link.name}
                icon={link.icon}
              />
            ))}
          </Group>
        ))}
        <PluginLinks />
      </Sidebar.Content>
    </>
  );
};
