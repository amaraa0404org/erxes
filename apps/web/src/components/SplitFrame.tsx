import { Aurora, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Logo } from '~/modules/auth/components/Logo';

/** A page outside the app: what it asks for, beside a picture on the brand's night sky. */
export const SplitFrame = ({
  aside,
  header,
  headline,
  children,
}: {
  aside?: ReactNode;
  header?: ReactNode;
  /** Said over the picture, in large type; both halves are then as wide. A phone shows it on top. */
  headline?: string;
  children: ReactNode;
}) => (
  <div
    className={cn(
      'grid min-h-dvh w-full bg-background',
      headline ? 'lg:grid-cols-2' : 'lg:grid-cols-welcome',
    )}
  >
    <aside aria-hidden className="sticky top-0 hidden h-dvh p-3 lg:block">
      <div className="size-full overflow-hidden rounded-2xl">
        <Aurora className="size-full">
          <div className="flex size-full flex-col p-8 xl:p-10">
            <Logo className="h-7 w-auto shrink-0 self-start" />
            <div className="my-auto flex w-full justify-center">
              <div className="flex w-full max-w-md flex-col gap-10">
                {headline && (
                  <p className="text-4xl leading-tight font-semibold tracking-tight text-balance">
                    {headline}
                  </p>
                )}
                {aside}
              </div>
            </div>
          </div>
        </Aurora>
      </div>
    </aside>
    <div className="@container relative isolate flex min-w-0 flex-col">
      {headline && (
        <div
          aria-hidden
          className="absolute inset-x-2 top-2 -z-10 h-44 overflow-hidden rounded-2xl lg:hidden"
        >
          <Aurora className="size-full">
            <p className="absolute bottom-5 left-5 max-w-60 text-2xl leading-tight font-semibold tracking-tight text-balance">
              {headline}
            </p>
          </Aurora>
        </div>
      )}
      <header
        className={cn(
          'grid grid-cols-2 items-start gap-x-4 gap-y-5 px-4 pt-4 sm:px-6 sm:pt-6 @3xl:grid-cols-welcome-header',
          headline && 'h-44 px-6 pt-6 lg:h-auto',
          !header && 'lg:hidden',
        )}
      >
        <Logo
          className={cn(
            'col-start-1 row-start-1 h-7 w-auto lg:hidden',
            headline ? 'text-white' : 'text-foreground',
          )}
        />
        {header}
      </header>
      {children}
    </div>
  </div>
);
