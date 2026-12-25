import type { PersonalIdentity } from '@erxes/core-contract';
import { AppBreadcrumb, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { ExtensionView } from './ExtensionView';
import { serverPageIcon, serverPageTitle } from './serverPages';

/** `/server/<extension>/<path>`: an extension's page about the whole server, for who may see it. */
export const ServerPage = ({ pages }: { pages: PersonalIdentity['serverPages'] }) => {
  const { i18n } = useTranslation();
  const { extension, page: path } = useParams();

  const page = pages.find((item) => item.extension === extension && item.path === path);

  if (!page) return <Navigate to={paths.personal.root} replace />;

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[
              {
                label: serverPageTitle(page, i18n.language),
                to: paths.serverPage(page.extension, page.path),
                icon: serverPageIcon,
              },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto max-w-6xl p-6">
          <ExtensionView key={`${page.extension}/${page.module}`} module={page} workspace={null} />
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
