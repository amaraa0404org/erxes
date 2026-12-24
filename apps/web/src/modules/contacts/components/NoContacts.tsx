import { IconBuilding, IconPlus, IconUsers } from '@tabler/icons-react';
import { Button, Empty, useListFilterParams } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EmptyList } from '~/components/EmptyList';
import { useSidePanel } from '~/modules/side-panel/useSidePanel';

const KINDS = {
  customer: {
    contentType: 'core:customer',
    state: 'customer',
    icon: IconUsers,
    add: 'customer.add._',
  },
  lead: { contentType: 'core:customer', state: 'lead', icon: IconUsers, add: 'lead.add._' },
  company: {
    contentType: 'core:company',
    state: 'customer',
    icon: IconBuilding,
    add: 'company.add._',
  },
  company_lead: {
    contentType: 'core:company',
    state: 'lead',
    icon: IconBuilding,
    add: 'company.add.lead',
  },
} as const;

/** A contact list with nobody in it: what goes there and the way to add the first one. */
export const NoContacts = ({ kind }: { kind: keyof typeof KINDS }) => {
  const { t } = useTranslation('contact');
  const { openNewRecord } = useSidePanel();
  const { search, filter } = useListFilterParams();
  const { contentType, state, icon: Icon, add } = KINDS[kind];

  if (search || filter) return <EmptyList />;

  return (
    <Empty className="absolute inset-x-0 top-1/4">
      <Empty.Header>
        <Empty.Media variant="icon">
          <Icon />
        </Empty.Media>
        <Empty.Title>{t(`none.${kind}.title`)}</Empty.Title>
        <Empty.Description>{t(`none.${kind}.description`)}</Empty.Description>
      </Empty.Header>
      <Button onClick={() => openNewRecord(contentType, { state })}>
        <IconPlus />
        {t(add)}
      </Button>
    </Empty>
  );
};
