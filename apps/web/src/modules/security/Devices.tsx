import type { AccountSecurity, PersonalSession } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconDeviceDesktop, IconDeviceMobile } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button } from 'erxes-ui';
import { QueryState } from '~/components/QueryState';
import { deviceOf } from '~/lib/device';
import { useConfirming, useSecured } from './confirmFirst';
import { useProblemToast } from './problems';
import { RowList, SecurityRow, SecurityRows } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';
import { When } from './When';

const Device = ({ session, method }: { session: PersonalSession; method?: string }) => {
  const { t } = useSecurityWords();
  const { id, current, userAgent, apps, updatedAt } = session;
  const name = deviceOf(userAgent);

  const end = useSecured(() => orpc.personal.endSession.call({ id }), {
    onError: useProblemToast(),
  });

  return (
    <SecurityRow
      icon={/Mobi|Android/.test(userAgent ?? '') ? IconDeviceMobile : IconDeviceDesktop}
      title={name}
      badge={current && <Badge variant="success">{t('this-device')}</Badge>}
      state={
        <>
          {!current && <When at={updatedAt} />}
          {method && <span>{method}</span>}
          {apps.map((app) => (
            <Badge key={app} variant="secondary">
              {app}
            </Badge>
          ))}
        </>
      }
      action={
        !current && (
          <Button
            variant="outline"
            aria-label={t('sign-out-of', { name })}
            pending={end.isPending}
            onClick={() => end.mutate(undefined)}
          >
            {t('sign-out')}
          </Button>
        )
      }
    />
  );
};

/** Ends every other session of the account, and leaves this browser signed in. */
export const SignOutOthers = ({ children }: { children: string }) => {
  const { owner } = useConfirming();

  const end = useSecured(() => orpc[owner].signOutOthers.call(), { onError: useProblemToast() });

  return (
    <Button variant="outline" pending={end.isPending} onClick={() => end.mutate(undefined)}>
      {children}
    </Button>
  );
};

/** The browsers the person is signed in on, and what each is signed in to. */
export const Devices = ({ methods }: Pick<AccountSecurity, 'methods'>) => {
  const { t } = useSecurityWords();
  const sessions = useQuery(orpc.personal.sessions.queryOptions());

  return (
    <SecurityRows
      title={t('devices')}
      action={
        sessions.data?.some(({ current }) => !current) && (
          <SignOutOthers>{t('sign-out-others')}</SignOutOthers>
        )
      }
    >
      <QueryState query={sessions}>
        {(rows) => (
          <RowList>
            {rows.map((session) => (
              <Device
                key={session.id}
                session={session}
                method={methods.find(({ id }) => id === session.method)?.label}
              />
            ))}
          </RowList>
        )}
      </QueryState>
    </SecurityRows>
  );
};
