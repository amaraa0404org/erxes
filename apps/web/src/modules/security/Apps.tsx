import type { AuthorizedApp } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconPlug } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { QueryState } from '~/components/QueryState';
import { useProblemToast } from './problems';
import { RowList, SecurityRow, SecurityRows } from './SecurityRows';
import { useSecurityWords } from './useSecurityWords';
import { When } from './When';

const App = ({ app: { familyId, name, workspace, createdAt } }: { app: AuthorizedApp }) => {
  const { t } = useSecurityWords();
  const { confirm } = useConfirm();
  const client = useQueryClient();

  const remove = useMutation(
    orpc.personal.revokeApp.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.personal.authorizedApps.key() }),
      onError: useProblemToast(),
    }),
  );

  const ask = () =>
    void confirm({
      message: t('remove-ask', { name }),
      options: { okLabel: t('remove'), variants: { ok: 'destructive' } },
    }).then(() => remove.mutate({ familyId }));

  return (
    <SecurityRow
      icon={IconPlug}
      title={name}
      state={
        <>
          <span className="truncate">{workspace}</span>
          <When at={createdAt} />
        </>
      }
      action={
        <Button
          variant="outline"
          aria-label={t('remove-app', { name })}
          pending={remove.isPending}
          onClick={ask}
        >
          {t('remove')}
        </Button>
      }
    />
  );
};

/** The apps that work in the person's name; nothing for somebody who let none in. */
export const Apps = () => {
  const { t } = useSecurityWords();
  const apps = useQuery(orpc.personal.authorizedApps.queryOptions());

  if (apps.isPending || apps.data?.length === 0) return null;

  return (
    <SecurityRows title={t('apps')}>
      <QueryState query={apps}>
        {(rows) => (
          <RowList>
            {rows.map((app) => (
              <App key={app.familyId} app={app} />
            ))}
          </RowList>
        )}
      </QueryState>
    </SecurityRows>
  );
};
