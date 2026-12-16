import type { IntegrationScope } from '@erxes/core-contract';
import { IconBuilding, IconUser } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Segmented } from '~/components/Segmented';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { useCan } from '~/modules/auth/session';
import type { Integration } from '../integrations/catalog';

/**
 * The scopes the member may connect: their own always, the organisation's when their role
 * manages it. With linked organisations personal connections live on Profile, so here only the
 * organisation's.
 */
export const useConnectionScope = (
  integration: Pick<Integration, 'scopes' | 'permission'>,
  wanted?: IntegrationScope,
) => {
  const can = useCan();
  const orgOnly = useWorkspaces()?.enabled === true;
  const manages = can(integration.permission);

  const shared: IntegrationScope[] = manages ? ['org'] : [];

  const open = orgOnly
    ? shared
    : integration.scopes.filter((scope) => scope === 'personal' || manages);

  const [picked, setScope] = useState<IntegrationScope>(
    wanted && open.includes(wanted) ? wanted : (open[0] ?? 'org'),
  );

  return { open, scope: orgOnly ? 'org' : picked, setScope };
};

export const ConnectionScopePicker = ({
  open,
  scope,
  onChange,
}: {
  open: IntegrationScope[];
  scope: IntegrationScope;
  onChange: (scope: IntegrationScope) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.connection' });

  const state = useWorkspaces();

  if (state?.enabled)
    return (
      <p className="text-sm text-muted-foreground">
        {t('owned-by', 'Connected for {{name}}', { name: state.current?.name })}
      </p>
    );

  if (open.length < 2) return null;

  return (
    <Segmented
      label={t('scope', 'Who uses it')}
      value={scope}
      onChange={onChange}
      options={[
        { value: 'org', label: t('scope-org', 'Organization'), icon: IconBuilding },
        { value: 'personal', label: t('scope-personal', 'Only me'), icon: IconUser },
      ]}
    />
  );
};
