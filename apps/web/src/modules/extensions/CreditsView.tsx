import type { ExtensionModule } from '@erxes/core-contract';
import type { ExtensionProps } from '@erxes/extension';
import { useSession } from '~/modules/auth/session';
import { ExtensionView } from './ExtensionView';
import { useCreditsSlot } from './useExtensionSlots';

type Placement = ExtensionProps['placement'];

const Shown = ({ module, placement }: { module: ExtensionModule; placement: Placement }) => {
  const { organization } = useSession();

  return (
    <ExtensionView
      module={module}
      workspace={{ orgId: organization.id, name: organization.name }}
      placement={placement}
      fallback={null}
      silentError
    />
  );
};

/** What the workspace has left to use, where an extension draws it (`web.credits`); else nothing. */
export const CreditsView = ({ placement }: { placement: Placement }) => {
  const module = useCreditsSlot();

  return module && <Shown module={module} placement={placement} />;
};
