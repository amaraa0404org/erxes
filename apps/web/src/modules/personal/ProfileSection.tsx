import type { Icon } from '@tabler/icons-react';
import { AppBreadcrumb, cn, PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';

/** Elevated card surface shared across Profile's pages: paper on cool canvas in light, subtle lift in dark. */
export const PROFILE_SURFACE =
  'rounded-xl border border-border/80 bg-background shadow-xs dark:bg-sidebar/70';

const CARD_TONES = {
  default: PROFILE_SURFACE,
  accent: 'rounded-xl border border-primary/25 bg-primary/5 shadow-xs dark:bg-primary/10',
  danger:
    'rounded-xl border border-destructive/25 bg-destructive/5 shadow-xs dark:bg-destructive/10',
} as const;

/** One Profile page's title and where it is. */
interface Heading {
  to: string;
  title: string;
  icon: Icon;
}

/** The page's header: its name (the bar above says it is the person's account) and its actions. */
const SectionHeader = ({ to, title, icon, actions }: Heading & { actions?: ReactNode }) => (
  <PageHeader>
    <PageHeader.Start>
      <AppBreadcrumb items={[{ label: title, to, icon }]} />
    </PageHeader.Start>
    {actions && <PageHeader.End>{actions}</PageHeader.End>}
  </PageHeader>
);

/**
 * A Profile page: its breadcrumb header, then its title and cards on a
 * softly tinted scroll canvas. `fill` gives the content the whole pane instead (the assistant).
 */
export const ProfileSection = ({
  actions,
  headerActions,
  hero,
  fill = false,
  children,
  ...heading
}: Heading & {
  actions?: ReactNode;
  headerActions?: ReactNode;
  /** Heads the page in place of its title, and holds the page's `h1`. */
  hero?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) => (
  <PageContainer>
    <SectionHeader {...heading} actions={actions} />
    {fill ? (
      <div className="flex min-h-0 flex-1">{children}</div>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col bg-sidebar/55 dark:bg-background">
        <ScrollArea fitWidth className="flex-1">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
            {hero ?? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  {heading.title}
                </h1>
                {headerActions}
              </div>
            )}
            {children}
          </div>
        </ScrollArea>
      </div>
    )}
  </PageContainer>
);

/** A titled card of one subject on a Profile page, with optional status badge, and footer bar. */
export const ProfileCard = ({
  title,
  description,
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
  badge?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  tone?: keyof typeof CARD_TONES;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}) => (
  <section className={cn('overflow-hidden', CARD_TONES[tone], className)}>
    <div className="flex flex-wrap items-center gap-3 p-5">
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

/** One subject on a Profile page without a card: its name at the side, what it holds beside it. */
export const ProfileRow = ({
  title,
  action,
  children,
}: {
  title: string;
  /** Under the name, such as a link to the subject's own page. */
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section className="grid gap-4 border-t border-border/70 pt-6 md:grid-cols-4 md:gap-8">
    <div className="flex items-baseline justify-between gap-3 md:flex-col md:justify-start md:gap-1.5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {action}
    </div>
    <div className="min-w-0 md:col-span-3">{children}</div>
  </section>
);
