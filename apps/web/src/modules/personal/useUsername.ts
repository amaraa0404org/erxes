import { Username } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useDebounce } from 'use-debounce';

/**
 * Whether the person may take the username they typed: what is wrong with it, or nothing. `own` is
 * the one they have.
 */
export const useUsername = (value: string, own: string | null) => {
  const { t } = useTranslation('personal');
  const parsed = Username.safeParse(value);
  const username = parsed.success ? parsed.data : null;
  const [asked] = useDebounce(username, 300);
  const changed = username !== null && username !== own;

  const check = useQuery(
    orpc.personal.checkUsername.queryOptions({
      input: { username: asked ?? '' },
      enabled: changed && asked !== null && asked !== own,
      staleTime: 10_000,
      retry: false,
    }),
  );

  const answered = changed && asked === username && check.isSuccess;
  const taken = answered && !check.data.free;

  return {
    /** As it is saved: lower case. Null while it can't be a username. */
    username,
    free: answered && check.data.free,
    error: username === null ? t('usernameInvalid') : taken ? t('usernameTaken') : undefined,
  };
};
