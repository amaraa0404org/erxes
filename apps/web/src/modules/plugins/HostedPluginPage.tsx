import { orpc } from '@erxes/core-contract/client';
import { IconPlugConnectedX } from '@tabler/icons-react';
import {
  AppBreadcrumb,
  AppLayout,
  Button,
  Empty,
  NavigationMenuLinkItem,
  PageContainer,
  PageHeader,
  Sidebar,
  useTopBarBranch,
  useToast,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { useAppliedTheme } from '~/modules/app/ThemeEffect';
import { NotFoundPage } from '~/modules/app/NotFoundPage';
import { useSession } from '~/modules/auth/session';
import { HostedFrame } from './HostedFrame';
import { namedIcon } from './namedIcon';
import { usePluginText } from './pluginText';
import type { HostedScreens } from './types';

interface HostedPlugin {
  name: string;
  title: string;
  screens: HostedScreens;
}

/** The plugin's frame on one of its pages, kept while the member goes between them. */
const Screen = ({ name, title, screens, page }: HostedPlugin & { page: string }) => {
  const { t, i18n } = useTranslation('common', { keyPrefix: 'plugins' });
  const { toast } = useToast();
  const navigate = useNavigate();
  const theme = useAppliedTheme();
  const { id: orgId, timezone } = useSession().organization;
  const [attempt, setAttempt] = useState(0);
  const [left, setLeft] = useState(false);
  // Each page says for itself whether it keeps to the top bar's branch.
  const [following, setFollowing] = useState<string>();
  const branchIds = useTopBarBranch(following === page && !left);

  if (left) {
    return (
      <Empty>
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconPlugConnectedX />
          </Empty.Media>
          <Empty.Title>{t('left', '{{title}} was closed', { title })}</Empty.Title>
        </Empty.Header>
        <Empty.Content>
          <Button
            variant="outline"
            onClick={() => {
              setAttempt(attempt + 1);
              setLeft(false);
            }}
          >
            {t('reopen', 'Open again')}
          </Button>
        </Empty.Content>
      </Empty>
    );
  }

  return (
    <HostedFrame
      key={`${screens.url}#${attempt}`}
      title={title}
      // The frame opens this workspace's page and no other, and needn't wait for a token to know it.
      src={`${screens.url}#${orgId}`}
      context={{
        page,
        theme,
        language: i18n.language,
        timezone,
        ...(branchIds && { branchIds }),
      }}
      pages={screens.pages.map(({ path }) => path)}
      getSession={() => orpc.plugins.session.call({ name })}
      onFollow={(branch) => setFollowing(branch ? page : undefined)}
      onNavigate={(next, atOnce) => void navigate(paths.appPage(name, next), { replace: atOnce })}
      onToast={({ tone, text }) =>
        toast({
          title,
          description: text,
          variant: tone === 'error' ? 'destructive' : 'success',
        })
      }
      onLeft={() => setLeft(true)}
    />
  );
};

/** Several pages: erxes draws their links and the page's title, the frame the rest. */
const Pages = ({ name, title, screens, page }: HostedPlugin & { page: string }) => {
  const text = usePluginText();
  const open = screens.pages.find(({ path }) => path === page);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <AppLayout
        id={`frame-${name}`}
        title={title}
        page={name}
        sidebar={
          <Sidebar.Group variant="flush">
            <Sidebar.GroupContent>
              <Sidebar.Menu>
                {screens.pages.map(({ path, title: label, icon }) => (
                  <NavigationMenuLinkItem
                    key={path}
                    to={paths.appPage(name, path)}
                    name={text(name, label)}
                    icon={namedIcon(icon)}
                  />
                ))}
              </Sidebar.Menu>
            </Sidebar.GroupContent>
          </Sidebar.Group>
        }
      >
        <PageContainer>
          <PageHeader>
            <PageHeader.Start>
              <AppBreadcrumb
                items={[
                  {
                    label: text(name, open?.title ?? title),
                    to: paths.appPage(name, page),
                    icon: namedIcon(open?.icon ?? 'puzzle'),
                  },
                ]}
              />
            </PageHeader.Start>
          </PageHeader>
          <div className="min-h-0 flex-1">
            <Screen name={name} title={title} screens={screens} page={page} />
          </div>
        </PageContainer>
      </AppLayout>
    </div>
  );
};

/** `/<plugin>/<page>` of a plugin whose screens run in a closed frame. */
export const HostedPluginPage = ({ name, title, screens }: HostedPlugin) => {
  const text = usePluginText();
  const page = useParams()['*']?.replace(/\/+$/, '') ?? '';
  const [first] = screens.pages;

  if (!page && first) return <Navigate to={paths.appPage(name, first.path)} replace />;

  if (!screens.pages.some(({ path }) => path === page)) return <NotFoundPage />;

  const shown = { name, title: text(name, title), screens, page };

  return screens.pages.length > 1 ? (
    <Pages {...shown} />
  ) : (
    <div className="min-h-0 min-w-0 flex-1">
      <Screen {...shown} />
    </div>
  );
};
