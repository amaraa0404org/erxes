import { useCan } from '~/modules/auth/session';

/** Whether they may see Integrations. Apart from the catalog, whose logos the menus don't need. */
export const useMayOpenIntegrations = () => {
  const can = useCan();

  return (
    can('integrations.manage') ||
    can('payments.manage') ||
    can('assistant.manage') ||
    can('ebarimt.view')
  );
};
