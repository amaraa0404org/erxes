import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { EmailChips } from './useEmailChips';

interface Invitation {
  emails: string[];
  role?: string;
  password?: string;
}

/**
 * Invites each email on its own, so one that can't be invited doesn't stop the others: it stays
 * in the field, and the toast says why. `onAllSent` runs when none stayed.
 */
export const useInviteEmails = (chips: EmailChips, onAllSent?: () => void) => {
  const client = useQueryClient();
  const { t } = useTranslation('common', { keyPrefix: 'invite' });

  return useMutation({
    mutationFn: ({ emails, ...access }: Invitation) =>
      Promise.all(
        emails.map((email) =>
          orpc.users.invite.call({ email, ...access }).then(
            () => ({ email, error: null }),
            (error: unknown) => ({ email, error }),
          ),
        ),
      ),
    onSuccess: (outcomes) => {
      const failed = outcomes.filter((outcome) => outcome.error !== null);
      const sent = outcomes.filter((outcome) => outcome.error === null).map(({ email }) => email);
      const [firstFailure] = failed;

      if (sent.length) {
        toast({ title: t('sent', { count: sent.length }), variant: 'success' });
        chips.remove(sent);
      }

      if (firstFailure) {
        toast({
          title: t('failed', { emails: failed.map((outcome) => outcome.email).join(', ') }),
          description: messageOf(firstFailure.error),
          variant: 'destructive',
        });
      } else onAllSent?.();

      return client.invalidateQueries({ queryKey: orpc.users.key() });
    },
  });
};
