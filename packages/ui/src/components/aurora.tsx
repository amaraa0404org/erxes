import type { ComponentProps } from 'react';
import { cn } from '../lib/utils';

/** components.css gives each light its colour, its place and how long one pass takes. */
const LIGHTS = ['violet', 'magenta', 'sky', 'blue'];

/**
 * The brand's night sky, slow lights behind `children`.
 * For a page with one thing on it, such as sign-in. Dark in both themes, so what sits on it is
 * white.
 */
export const Aurora = ({ className, children, ...props }: ComponentProps<'div'>) => (
  <div className={cn('aurora relative isolate overflow-hidden', className)} {...props}>
    <div aria-hidden className="absolute inset-0 -z-10">
      {LIGHTS.map((light) => (
        <div key={light} data-light={light} className="aurora-light" />
      ))}
      <div className="aurora-grain" />
    </div>
    {children}
  </div>
);
