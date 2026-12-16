import type { Icon } from '@tabler/icons-react';
import { IconUserCircle } from '@tabler/icons-react';
import { AppBreadcrumb, cn, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';

/** One Profile page's title and where it is, the trail starting at the account. */
interface Heading {
  to: string;
  title: string;
  icon: Icon;
}

/** The page's header: the trail from the account, and the page's own actions. */
const SectionHeader = ({ to, title, icon, actions }: Heading & { actions?: ReactNode }) => {
  const { t } = useTranslation('personal');

  const items = [
    { label: t('account'), to: paths.personal.root, icon: IconUserCircle },
    ...(to === paths.personal.root ? [] : [{ label: title, to, icon }]),
  ];

  return (
    <PageHeader>
      <PageHeader.Start>
        <AppBreadcrumb items={items} />
      </PageHeader.Start>
      {actions && <PageHeader.End>{actions}</PageHeader.End>}
    </PageHeader>
  );
};

/**
 * A Profile page: its header, then its title, what it is for and its content in one column.
 * `fill` gives the content the whole pane instead (the assistant's chat).
 */
export const ProfileSection = ({
  help,
  actions,
  fill = false,
  children,
  ...heading
}: Heading & {
  help?: string;
  actions?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) => (
  <PageContainer>
    <SectionHeader {...heading} actions={actions} />
    {fill ? (
      <div className="flex min-h-0 flex-1">{children}</div>
    ) : (
      <ScrollArea className="flex-1">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-6">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{heading.title}</h1>
            {help && <p className="text-sm text-muted-foreground">{help}</p>}
          </div>
          {children}
        </div>
      </ScrollArea>
    )}
  </PageContainer>
);

/** A titled card of one subject on a Profile page. */
export const ProfileCard = ({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) => (
  <section
    className={cn('flex flex-col gap-4 rounded-lg border bg-background p-4 sm:p-5', className)}
  >
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </div>
    {children}
  </section>
);
