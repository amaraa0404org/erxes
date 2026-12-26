import { isApiError, messageOf } from '@erxes/core-contract/client';
import { useToast } from 'erxes-ui';
import { isMadeAlready } from '~/modules/passkeys/passkeys';
import { useSecurityWords } from './useSecurityWords';

/** What went wrong with a change to the account, in the person's language where it is usual. */
export const useProblem = () => {
  const { t } = useSecurityWords();

  return (error: unknown) => {
    if (isApiError(error, 'WRONG_PASSWORD')) return t('wrong-password');

    if (isApiError(error, 'WRONG_CODE')) return t('wrong-code');

    if (isApiError(error, 'WRONG_PASSKEY')) return t('wrong-passkey');

    if (isMadeAlready(error)) return t('passkey-made');

    if (isApiError(error, 'SAME_PASSWORD')) return t('same-password');

    if (isApiError(error, 'LAST_LOGIN')) return t('last-way-in');

    if (isApiError(error, 'CONFIRM_FIRST')) return t('confirm-title');

    return messageOf(error);
  };
};

/** Says it in a toast, for a change made from a row. */
export const useProblemToast = () => {
  const { toast } = useToast();
  const problem = useProblem();

  return (error: unknown) => toast({ variant: 'destructive', title: problem(error) });
};
