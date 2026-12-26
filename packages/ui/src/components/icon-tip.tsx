import type { ComponentProps, ReactElement } from 'react';
import { Kbd } from './kbd';
import { Tooltip } from './tooltip';

/** The hover label of an icon-only button, with its shortcut if it has one. */
export const IconTip = ({
  label,
  hotkey,
  side = 'bottom',
  children,
}: {
  label: string;
  hotkey?: string;
  side?: ComponentProps<typeof Tooltip.Content>['side'];
  children: ReactElement;
}) => (
  <Tooltip.Provider delay={300}>
    <Tooltip>
      <Tooltip.Trigger render={children} />
      <Tooltip.Content side={side}>
        <span className="flex items-center gap-1.5">
          {label}
          {hotkey && <Kbd>{hotkey}</Kbd>}
        </span>
      </Tooltip.Content>
    </Tooltip>
  </Tooltip.Provider>
);
