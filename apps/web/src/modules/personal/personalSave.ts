import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LANGUAGES, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

/**
 * Saves the person's own preferences (`personal.update`), read again after, with the switch for
 * desktop alerts the inbox carries; a failure toasts.
 */
export const usePersonalSave = () => {
  const client = useQueryClient();
  const { toast } = useToast();

  return useMutation(
    orpc.personal.update.mutationOptions({
      onSuccess: () =>
        Promise.all([
          client.invalidateQueries({ queryKey: orpc.personal.get.key() }),
          client.invalidateQueries({ queryKey: orpc.personal.inbox.key() }),
        ]),
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );
};

/**
 * Switches the UI's language. With linked organisations it is the person's, saved to their
 * account so every workspace and device opens in it; alone, this browser's.
 */
export const useChangeLanguage = () => {
  const { i18n } = useTranslation();
  const save = usePersonalSave();
  const personal = useWorkspaces()?.personal === true;

  return (value: string) => {
    const language = LANGUAGES.find(({ code }) => code === value)?.code;

    if (!language) return;

    void i18n.changeLanguage(language);

    if (personal) save.mutate({ language });
  };
};
