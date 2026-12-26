import type { AccountSecurity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { type Owner, ConfirmingContext } from './confirmFirst';
import { ConfirmForm } from './ConfirmForm';
import { SecurityDialog } from './SecurityDialog';
import { useSecurityWords } from './useSecurityWords';

/**
 * Gives what is inside it `useConfirmFirst` and `useSecured`, and shows the one dialog they ask
 * in. A dialog that changes something has one of its own, so this opens over it.
 */
export const ConfirmFirst = ({
  owner,
  security,
  children,
}: {
  owner: Owner;
  security: AccountSecurity;
  children: ReactNode;
}) => {
  const { t } = useSecurityWords();
  const client = useQueryClient();
  const [asked, setAsked] = useState<{ answer: (confirmed: boolean) => void } | null>(null);

  const ask = () =>
    new Promise<boolean>((resolve) => {
      setAsked({ answer: resolve });
    });

  const finish = (confirmed: boolean) => {
    if (confirmed)
      client.setQueryData(
        orpc[owner].security.queryKey(),
        (known) => known && { ...known, confirm: { ...known.confirm, done: true } },
      );

    asked?.answer(confirmed);
    setAsked(null);
  };

  return (
    <ConfirmingContext value={{ owner, ask }}>
      {children}
      <SecurityDialog
        title={t('confirm-title')}
        open={asked !== null}
        onClose={() => finish(false)}
      >
        <ConfirmForm owner={owner} security={security} onConfirmed={() => finish(true)} />
      </SecurityDialog>
    </ConfirmingContext>
  );
};
