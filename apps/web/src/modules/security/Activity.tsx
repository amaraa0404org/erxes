import type { AccountActivity, AccountSecurity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import {
  type Icon,
  IconArrowBackUp,
  IconCircleCheck,
  IconCircleX,
  IconShieldLock,
  IconTrash,
  IconUserCheck,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { QueryState } from '~/components/QueryState';
import { deviceOf } from '~/lib/device';
import type { Owner } from './confirmFirst';
import { RowList, SecurityRow, SecurityRows } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';
import { When } from './When';

const SHOWN = 5;

const EVENTS: Record<AccountActivity['action'], { icon: Icon; word: string }> = {
  'account.created': { icon: IconUserCheck, word: 'activity-created' },
  'account.updated': { icon: IconUserCheck, word: 'activity-updated' },
  'account.signed_in': { icon: IconCircleCheck, word: 'activity-signed-in' },
  'account.sign_in_failed': { icon: IconCircleX, word: 'activity-sign-in-failed' },
  'account.password_changed': { icon: IconShieldLock, word: 'activity-password-changed' },
  'account.method_connected': { icon: IconShieldLock, word: 'activity-method-connected' },
  'account.method_removed': { icon: IconShieldLock, word: 'activity-method-removed' },
  'account.passkey_added': { icon: IconShieldLock, word: 'activity-passkey-added' },
  'account.passkey_removed': { icon: IconShieldLock, word: 'activity-passkey-removed' },
  'account.two_factor_enabled': { icon: IconShieldLock, word: 'activity-two-factor-on' },
  'account.two_factor_disabled': { icon: IconShieldLock, word: 'activity-two-factor-off' },
  'account.sessions_ended': { icon: IconShieldLock, word: 'activity-sessions-ended' },
  'account.workspace_deleted': { icon: IconTrash, word: 'activity-workspace-deleted' },
  'account.workspace_restored': { icon: IconArrowBackUp, word: 'activity-workspace-restored' },
};

type Methods = AccountSecurity['methods'];

const Event = ({ entry, methods }: { entry: AccountActivity; methods: Methods }) => {
  const { t } = useSecurityWords();
  const { icon, word } = EVENTS[entry.action];
  const method = methods.find(({ id }) => id === entry.method)?.label;
  const device = entry.userAgent && deviceOf(entry.userAgent);

  return (
    <SecurityRow
      icon={icon}
      title={t(word)}
      state={
        <>
          <When at={entry.createdAt} />
          {[entry.workspace, method, device, entry.ip].map(
            (detail) => detail && <span key={detail}>{detail}</span>,
          )}
        </>
      }
    />
  );
};

/** Sign-ins and changes to how the account is protected, the latest first. */
export const Activity = ({ owner, methods }: { owner: Owner; methods: Methods }) => {
  const { t } = useSecurityWords();
  const activity = useQuery(orpc[owner].activity.queryOptions());
  const [all, setAll] = useState(false);

  if (activity.data?.length === 0) return null;

  const more = !all && (activity.data?.length ?? 0) > SHOWN;

  return (
    <SecurityRows
      title={t('activity')}
      action={
        more && (
          <Button variant="ghost" onClick={() => setAll(true)}>
            {t('show-all')}
          </Button>
        )
      }
    >
      <QueryState query={activity}>
        {(rows) => (
          <RowList>
            {rows.slice(0, all ? undefined : SHOWN).map((entry) => (
              <Event key={entry.id} entry={entry} methods={methods} />
            ))}
          </RowList>
        )}
      </QueryState>
    </SecurityRows>
  );
};
