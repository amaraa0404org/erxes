import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type PersonOption, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Invitees } from './useInvitees';

interface Invitation {
  invitees: PersonOption[];
  role?: string;
  /** A first password, for people invited by email to a server without accounts. */
  password?: string;
}

const inviteOne = (
  { id, isEmail }: PersonOption,
  { role, password }: Omit<Invitation, 'invitees'>,
) =>
  isEmail
    ? orpc.users.invite.call({ email: id, role, password })
    : orpc.people.invite.call({ accountId: id, role });

/**
 * Invites each person on their own, so one who can't be invited doesn't stop the others: they
 * stay in the field, and the toast says why. `onAllSent` runs when none stayed.
 */
export const useInvite = (field: Pick<Invitees, 'remove'>, onAllSent?: () => void) => {
  const client = useQueryClient();
  const { t } = useTranslation('common', { keyPrefix: 'invite' });

  return useMutation({
    mutationFn: ({ invitees, ...access }: Invitation) =>
      Promise.all(
        invitees.map((invitee) =>
          inviteOne(invitee, access).then(
            () => ({ invitee, error: null }),
            (error: unknown) => ({ invitee, error }),
          ),
        ),
      ),
    onSuccess: (outcomes) => {
      const failed = outcomes.filter((outcome) => outcome.error !== null);
      const sent = outcomes.filter((outcome) => outcome.error === null);
      const [firstFailure] = failed;

      if (sent.length) {
        toast({ title: t('sent', { count: sent.length }), variant: 'success' });
        field.remove(sent.map(({ invitee }) => invitee));
      }

      if (firstFailure) {
        toast({
          title: t('failed', { names: failed.map(({ invitee }) => invitee.name).join(', ') }),
          description: messageOf(firstFailure.error),
          variant: 'destructive',
        });
      } else onAllSent?.();

      return Promise.all([
        client.invalidateQueries({ queryKey: orpc.users.key() }),
        client.invalidateQueries({ queryKey: orpc.people.key() }),
      ]);
    },
  });
};
