import type { AccountSecurity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconLink } from '@tabler/icons-react';
import { Badge, Button, useConfirm } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { methodAddress } from '~/modules/auth/signInFlow';
import { useConfirmFirst, useSecured } from './confirmFirst';
import { useProblemToast } from './problems';
import { SecurityRow } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';

type Method = AccountSecurity['methods'][number];

/** This page as it is, without what connecting said the last time. */
const thisPage = () => {
  const url = new URL(window.location.href);

  url.searchParams.delete('problem');

  return `${url.pathname}${url.search}`;
};

/** Google and the like: which account of it signs in here, connected or let go. */
const MethodRow = ({ method: { id, label, email } }: { method: Method }) => {
  const { t } = useSecurityWords();
  const { confirm } = useConfirm();
  const first = useConfirmFirst();

  const disconnect = useSecured(() => orpc.personal.disconnectMethod.call({ method: id }), {
    onError: useProblemToast(),
  });

  const connect = async () => {
    if (await first())
      window.location.assign(
        `${methodAddress(id)}?connect=1&next=${encodeURIComponent(thisPage())}`,
      );
  };

  const ask = () =>
    void confirm({
      message: t('disconnect-ask', { name: label }),
      options: { okLabel: t('disconnect'), variants: { ok: 'destructive' } },
    }).then(() => disconnect.mutate(undefined));

  return (
    <SecurityRow
      icon={IconLink}
      title={label}
      state={
        email ? (
          <span className="truncate">{email}</span>
        ) : (
          <Badge variant="muted">{t('not-connected')}</Badge>
        )
      }
      action={
        email ? (
          <Button variant="outline" pending={disconnect.isPending} onClick={ask}>
            {t('disconnect')}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void connect()}>
            {t('connect')}
          </Button>
        )
      }
    />
  );
};

export const MethodRows = ({ methods }: { methods: Method[] }) =>
  methods.map((method) => <MethodRow key={method.id} method={method} />);

/** Connecting comes back here with what went wrong, when something did. */
export const ConnectProblem = () => {
  const { t } = useSecurityWords();
  const [problem] = useQueryState('problem');

  // Never what the address says: anybody can write one.
  return problem === null ? null : (
    <p role="alert" className="text-sm text-destructive-text">
      {problem === 'taken' ? t('method-taken') : t('connect-failed')}
    </p>
  );
};
