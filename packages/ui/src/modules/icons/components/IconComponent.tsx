import { useAtomValue } from 'jotai';
import { Icon123, type TablerIcon } from '@tabler/icons-react';
import type { ComponentProps } from 'react';
import { iconsState } from '../states/iconsState';

/**
 * A Tabler icon by its name, such as one stored on a record.
 * It shows `fallback` for an unknown name, or until `IconsProvider` has loaded the icons.
 */
export const IconComponent = ({
  name,
  fallback = Icon123,
  ...props
}: ComponentProps<TablerIcon> & {
  name?: string;
  fallback?: TablerIcon;
}) => {
  const icons = useAtomValue(iconsState);
  const Icon = (name && icons[name]) || fallback;

  return <Icon {...props} />;
};
