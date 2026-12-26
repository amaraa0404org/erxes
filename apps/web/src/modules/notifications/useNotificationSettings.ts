import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { usePersonalSave } from '~/modules/personal/personalSave';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { refreshNotifications, useInbox } from './useInbox';

const settingsQuery = orpc.notifications.settings.queryOptions({ staleTime: 60_000 });

const useSaveSettings = () => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const client = useQueryClient();
  const { toast } = useToast();

  return useMutation(
    orpc.notifications.updateSettings.mutationOptions({
      onSuccess: (settings) => {
        client.setQueryData(settingsQuery.queryKey, settings);
        refreshNotifications(client);
      },
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('settings-failed', 'Could not save notification settings'),
          description: messageOf(error),
        }),
    }),
  );
};

/** How this workspace's member is told: by email, in the browser, and per group. */
export const useNotificationSettings = () => {
  const query = useQuery(settingsQuery);

  return {
    settings: query.data,
    loading: query.isPending,
    error: query.error,
    refetch: query.refetch,
    update: useSaveSettings(),
  };
};

/**
 * Desktop alerts in the browser, on or off: the person's own switch, for every workspace they are
 * in, or without an account this member's.
 */
export const useBrowserAlerts = () => {
  const personal = useWorkspaces()?.personal === true;
  const { data, error, refetch } = useInbox();
  const ofPerson = usePersonalSave();
  const ofMember = useSaveSettings();

  return {
    /** Undefined until it is known. */
    browser: data?.browser,
    error,
    refetch,
    saving: ofPerson.isPending || ofMember.isPending,
    save: ({ browser }: { browser: boolean }) =>
      personal ? ofPerson.mutate({ notifyInBrowser: browser }) : ofMember.mutate({ browser }),
  };
};
