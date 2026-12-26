import { IconDevices } from '@tabler/icons-react';
import { useRef } from 'react';
import { QueryState } from '~/components/QueryState';
import { useSetupStatus } from '~/modules/auth/session';
import { Activity } from './Activity';
import { Apps } from './Apps';
import { ConfirmFirst } from './ConfirmFirst';
import { type Owner, useSecurityQuery } from './confirmFirst';
import { Devices, SignOutOthers } from './Devices';
import { ConnectProblem, MethodRows } from './MethodRows';
import { PasskeyRow } from './PasskeyRow';
import { PasswordRow } from './PasswordRow';
import { ReturnFocusContext } from './returnFocus';
import { RowList, SecurityRow, SecurityRows } from './SecurityRows';
import { TwoFactorRows } from './TwoFactorRows';
import { useSecurityWords } from './useSecurityWords';

/** A member has one session everywhere: the others are signed out together. */
const OtherDevices = () => {
  const { t } = useSecurityWords();

  return (
    <SecurityRow
      icon={IconDevices}
      title={t('other-devices')}
      action={<SignOutOthers>{t('sign-out')}</SignOutOthers>}
    />
  );
};

/**
 * Password & security, the whole page: how somebody signs in and what guards it, where they are
 * signed in, the apps that work in their name, and what happened. A member (`auth`) of a server
 * with one workspace has the first and the last.
 */
export const SecurityPanel = ({ owner }: { owner: Owner }) => {
  const security = useSecurityQuery(owner);
  const setup = useSetupStatus(true);
  const page = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement>(null);

  // The page itself once what they pressed is gone, as "Set up" is when two-factor is on.
  const onPage = () => (focused.current?.isConnected ? focused.current : page.current);

  return (
    <QueryState query={security}>
      {(shown) => (
        <ReturnFocusContext value={onPage}>
          <ConfirmFirst owner={owner} security={shown}>
            <div
              ref={page}
              tabIndex={-1}
              className="grid gap-8 outline-none"
              onFocus={({ currentTarget, target }) => {
                // Focus inside a dialog of this page comes by here too.
                if (currentTarget.contains(target)) focused.current = target;
              }}
            >
              <div className="grid gap-2.5">
                <ConnectProblem />
                <SecurityRows>
                  <RowList>
                    {setup.data?.signIn.password !== false && <PasswordRow security={shown} />}
                    {owner === 'personal' && <PasskeyRow security={shown} />}
                    <TwoFactorRows security={shown} />
                    <MethodRows methods={shown.methods} />
                    {owner === 'auth' && <OtherDevices />}
                  </RowList>
                </SecurityRows>
              </div>
              {owner === 'personal' && (
                <>
                  <Devices methods={shown.methods} />
                  <Apps />
                </>
              )}
              <Activity owner={owner} methods={shown.methods} />
            </div>
          </ConfirmFirst>
        </ReturnFocusContext>
      )}
    </QueryState>
  );
};
