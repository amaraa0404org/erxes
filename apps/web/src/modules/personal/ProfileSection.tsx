import type { Icon } from '@tabler/icons-react';
import { IconUserCircle } from '@tabler/icons-react';
import { AppBreadcrumb, cn, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';

/** Elevated card surface shared across Profile's pages: paper on cool canvas in light, subtle lift in dark. */
export const PROFILE_SURFACE =
  'rounded-xl border border-border/80 bg-background shadow-xs dark:bg-sidebar/70';

const CARD_TONES = {
  default: PROFILE_SURFACE,
  accent: 'rounded-xl border border-primary/25 bg-primary/5 shadow-xs dark:bg-primary/10',
  danger:
    'rounded-xl border border-destructive/25 bg-destructive/5 shadow-xs dark:bg-destructive/10',
} as const;

const ICON_TONES = {
  default: 'border-border/70 bg-muted/60 text-muted-foreground',
  accent: 'border-primary/20 bg-primary/15 text-primary-text',
  danger: 'border-destructive/20 bg-destructive/15 text-destructive-text',
} as const;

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
 * A Profile page: its breadcrumb header, then its icon-badged title, help line, and cards on a
 * softly tinted scroll canvas. `fill` gives the content the whole pane instead (the assistant).
 */
export const ProfileSection = ({
  help,
  actions,
  headerActions,
  fill = false,
  children,
  ...heading
}: Heading & {
  help?: string;
  actions?: ReactNode;
  headerActions?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) => {
  const HeadingIcon = heading.icon;

  return (
    <PageContainer>
      <SectionHeader {...heading} actions={actions} />
      {fill ? (
        <div className="flex min-h-0 flex-1">{children}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col bg-sidebar/55 dark:bg-background">
          <ScrollArea fitWidth className="flex-1">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary-text"
                  >
                    <HeadingIcon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                      {heading.title}
                    </h1>
                    {help && (
                      <p className="text-sm leading-relaxed text-muted-foreground">{help}</p>
                    )}
                  </div>
                </div>
                {headerActions}
              </div>
              {children}
            </div>
          </ScrollArea>
        </div>
      )}
    </PageContainer>
  );
};

/** A titled card of one subject on a Profile page, with optional icon, status badge, and footer bar. */
export const ProfileCard = ({
  title,
  description,
  icon: CardIcon,
  badge,
  actions,
  footer,
  tone = 'default',
  className,
  bodyClassName,
  children,
}: {
  title: string;
  description?: ReactNode;
  icon?: Icon;
  badge?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  tone?: keyof typeof CARD_TONES;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}) => (
  <section className={cn('overflow-hidden', CARD_TONES[tone], className)}>
    <div className="flex flex-wrap items-start gap-3 p-5">
      {CardIcon && (
        <span
          aria-hidden
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border',
            ICON_TONES[tone],
          )}
        >
          <CardIcon className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {badge}
        </div>
        {description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children && <div className={cn('px-5 pb-5', bodyClassName)}>{children}</div>}
    {footer && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/25 px-5 py-3">
        {footer}
      </div>
    )}
  </section>
);
