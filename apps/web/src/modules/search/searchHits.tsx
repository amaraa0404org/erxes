import type { SearchType } from '@erxes/core-contract/values';
import { messageOf } from '@erxes/core-contract/client';
import {
  IconBuilding,
  IconHierarchy2,
  IconPackage,
  IconUser,
  IconUserCircle,
} from '@tabler/icons-react';
import { Command } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';

type Icon = ComponentType<{ className?: string }>;

/**
 * How each core type is named and drawn, the panel its records open in here, and the page
 * that opens one in another organisation.
 */
export const CORE_TYPES: Record<
  SearchType,
  { label: string; icon: Icon; contentType?: string; path: (id: string) => string }
> = {
  customer: {
    label: 'People',
    icon: IconUser,
    contentType: 'core:customer',
    path: paths.contacts.customer,
  },
  company: {
    label: 'Companies',
    icon: IconBuilding,
    contentType: 'core:company',
    path: paths.contacts.company,
  },
  product: {
    label: 'Products',
    icon: IconPackage,
    contentType: 'core:product',
    path: paths.products.product,
  },
  member: {
    label: 'Team members',
    icon: IconUserCircle,
    contentType: 'core:user',
    path: paths.settings.teamMember,
  },
  unit: {
    label: 'Branches and departments',
    icon: IconHierarchy2,
    path: () => paths.settings.structure,
  },
};

export const HitItem = ({
  value,
  icon: ItemIcon,
  title,
  subtitle,
  leadsTo,
  onSelect,
}: {
  value: string;
  icon: Icon;
  title: string;
  subtitle?: ReactNode;
  /** The page of this workspace it opens, if it opens one. */
  leadsTo?: string;
  onSelect: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });

  return (
    <Command.Item value={value} data-leads-to={leadsTo} onSelect={onSelect}>
      <ItemIcon className="text-muted-foreground" />
      <span className="truncate">{title || t('untitled', 'Untitled')}</span>
      {subtitle && (
        <span className="ml-auto flex min-w-0 items-center gap-2 truncate text-xs text-muted-foreground">
          {subtitle}
        </span>
      )}
    </Command.Item>
  );
};

export const GroupFailed = ({ error }: { error: Error }) => {
  const { t } = useTranslation('common', { keyPrefix: 'search' });

  return (
    <p className="px-2 py-1.5 text-xs text-destructive-text">
      {t('failed', 'Could not search here')}: {messageOf(error)}
    </p>
  );
};
