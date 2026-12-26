import type { Organization } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** Saves the organisation and gives the whole app its new name, logo, country and currency. */
export const useSaveOrganization = (onSaved?: (organization: Organization) => void) => {
  const { t } = useTranslation('settings', { keyPrefix: 'general' });
  const client = useQueryClient();
  const { toast } = useToast();

  return useMutation(
    orpc.organizations.update.mutationOptions({
      onSuccess: (organization) => {
        client.setQueryData(orpc.auth.me.queryKey(), (session) =>
          session ? { ...session, organization } : session,
        );
        void client.invalidateQueries({ queryKey: orpc.organizations.key() });
        // The workspace rail and the person's profile list it too.
        void client.invalidateQueries({ queryKey: orpc.workspaces.key() });
        void client.invalidateQueries({ queryKey: orpc.personal.key() });
        onSaved?.(organization);
        toast({ title: t('saved', 'Workspace saved') });
      },
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('save-failed', 'Could not save'),
          description: messageOf(error),
        }),
    }),
  );
};
