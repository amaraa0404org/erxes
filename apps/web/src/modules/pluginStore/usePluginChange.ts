import type { StorePlugin } from '@erxes/extension';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useConfirm, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

interface Change {
  name: string;
  /** What the page says it may do: nothing it asks for later comes along. */
  scopes: string[];
  sites: string[];
  title: string;
  install: boolean;
}

/** Installs (or approves) and uninstalls one of `plugins`, updating the list in place. */
export const usePluginChange = (plugins: StorePlugin[]) => {
  const { t } = useTranslation('marketplace');
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: ({ name, scopes, sites, install }: Change) =>
      install
        ? orpc.plugins.install.call({ name, scopes, sites })
        : orpc.plugins.uninstall.call({ name }),
    onSuccess: async (next, { title, install }) => {
      // What the member may do comes with the plugin, whose pages show by it: before they can open it.
      await client.invalidateQueries({ queryKey: orpc.auth.me.key() });
      client.setQueryData(orpc.plugins.list.queryKey(), (current) =>
        current
          ? { data: current.data.map((item) => (item.name === next.name ? next : item)) }
          : current,
      );
      toast({
        variant: 'success',
        title: install ? t('added', { title }) : t('removed', { title }),
      });

      // The app launcher loads plugin UIs from the installed list; the plan says what is installed.
      await Promise.all([
        client.invalidateQueries({ queryKey: orpc.plugins.list.key() }),
        client.invalidateQueries({ queryKey: orpc.plugins.get.key() }),
        client.invalidateQueries({ queryKey: orpc.saas.key() }),
      ]);
    },
    onError: (error) =>
      toast({ variant: 'destructive', title: t('failed'), description: messageOf(error) }),
  });

  const shown = (name: string) => {
    const plugin = plugins.find((item) => item.name === name);

    return {
      name,
      title: plugin?.title ?? name,
      scopes: plugin?.access.map(({ scope }) => scope) ?? [],
      sites: plugin?.sites ?? [],
    };
  };

  return {
    changing: change.isPending,
    install: (name: string) => change.mutate({ ...shown(name), install: true }),
    uninstall: (name: string) => {
      const plugin = shown(name);
      const { title } = plugin;

      void confirm({
        message: t('uninstall-question', { title }),
        options: { description: t('uninstall-help'), okLabel: t('uninstall') },
      }).then(() => change.mutate({ ...plugin, install: false }));
    },
  };
};
