import type { Deletion } from '@erxes/core-contract';
import { isApiError, orpc } from '@erxes/core-contract/client';
import { isSameName } from '@erxes/core-contract/workspaceName';
import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, forgetWorkspaceStorage, Input, Label, Spinner } from 'erxes-ui';
import { type SubmitEvent, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { useSetupStatus } from '~/modules/auth/session';
import { useSecurityQuery } from '~/modules/security/confirmFirst';
import { ConfirmForm } from '~/modules/security/ConfirmForm';
import { useSecurityWords } from '~/modules/security/useSecurityWords';
import { useRefreshWorkspaces } from '../add/useRefreshWorkspaces';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { personQuery } from './DeletedWorkspaces';
import { useDeleteLink } from './deleteLink';
import { DeletionCounts, DeletionDays } from './DeletionPicture';

/** Where they go once it is deleted: the list it can be restored from, or the page for a first one. */
const useAfterwards = (orgId: string) => {
  const client = useQueryClient();

  return () => {
    const mine = client.getQueryData(orpc.personal.get.queryKey())?.organizations ?? [];

    forgetWorkspaceStorage(orgId);
    window.location.assign(
      mine.some((other) => other.orgId !== orgId) ? paths.personal.workspaces : paths.home,
    );
  };
};

/** What goes and until when it can be brought back; deleted once they typed its name. */
const Question = ({
  deletion,
  onClose,
  onUnproved,
}: {
  deletion: Deletion;
  onClose: () => void;
  /** Ten minutes passed since they showed it is them. */
  onUnproved: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { orgId, name, logoUrl } = deletion;
  const id = useId();
  const [typed, setTyped] = useState('');
  const afterwards = useAfterwards(orgId);

  const remove = useMutation(
    orpc.personal.deleteWorkspace.mutationOptions({
      onSuccess: afterwards,
      onError: (error) => {
        if (isApiError(error, 'CONFIRM_FIRST')) onUnproved();
      },
    }),
  );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    if (isSameName(typed, name)) remove.mutate({ organizationId: orgId, name: typed });
  };

  return (
    <form onSubmit={submit} className="grid gap-6">
      <div className="flex items-center gap-3">
        <WorkspaceBadge name={name} logoUrl={logoUrl} orgId={orgId} size="xl" />
        <Dialog.Title className="min-w-0">
          <span className="leading-6 wrap-anywhere">{t('title', { name })}</span>
        </Dialog.Title>
      </div>
      <DeletionCounts deletion={deletion} />
      <DeletionDays deletion={deletion} />
      <div className="grid gap-2">
        <Label htmlFor={id} className="wrap-anywhere">
          {t('type-name', { name })}
        </Label>
        <Input
          id={id}
          value={typed}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
        />
      </div>
      <ErrorLine error={remove.error} />
      <Dialog.Footer>
        <Button variant="ghost" size="lg" disabled={remove.isPending} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          type="submit"
          variant="destructive"
          size="lg"
          disabled={!isSameName(typed, name)}
          pending={remove.isPending || remove.isSuccess}
        >
          {t('delete')}
        </Button>
      </Dialog.Footer>
    </form>
  );
};

/**
 * To the sign-in server, where they show it is them, and back to this question. Whoever turns back
 * on the way finds the page without it.
 */
const ProveElsewhere = ({ orgId }: { orgId: string }) => {
  const { language } = useTranslation().i18n;
  const [, setLink] = useDeleteLink();

  useEffect(() => {
    const next = `${window.location.pathname}?${new URLSearchParams({ delete: orgId, proved: 'true' }).toString()}`;
    const trip = new URLSearchParams({ fresh: '1', lang: language, next }).toString();

    void setLink(null).then(() => window.location.assign(`${SIGN_IN_START}?${trip}`));
  }, [language, orgId, setLink]);

  return <Spinner area="lg" />;
};

const Steps = ({
  orgId,
  proved,
  onProved,
  onClose,
}: {
  orgId: string;
  /** Back from the sign-in server, where they went to show it is them. */
  proved: boolean;
  onProved: () => void;
  onClose: () => void;
}) => {
  const { t } = useSecurityWords();
  const { t: words } = useTranslation('workspace', { keyPrefix: 'delete' });
  const refresh = useRefreshWorkspaces();
  const setup = useSetupStatus(true);
  const security = useSecurityQuery('personal');

  const deletion = useQuery(
    orpc.personal.deletion.queryOptions({
      input: { organizationId: orgId },
      staleTime: 0,
      gcTime: 0,
      retry: false,
    }),
  );

  // Deleted meanwhile, or not theirs any more: the list says so.
  const gone = isApiError(deletion.error, 'NOT_FOUND');
  const isThem = security.data?.confirm.done;

  useEffect(() => {
    if (gone) refresh();

    if (gone || (proved && isThem === false)) onClose();
    else if (proved && isThem) onProved();
  });

  if (gone || proved || setup.isPending) return <Spinner area="lg" />;

  return (
    <QueryState query={security}>
      {(known) => {
        if (known.confirm.done)
          return (
            <QueryState query={deletion}>
              {(shown) => (
                <Question
                  deletion={shown}
                  onClose={onClose}
                  onUnproved={() => void security.refetch()}
                />
              )}
            </QueryState>
          );

        if (setup.data?.signInPage) return <ProveElsewhere orgId={orgId} />;

        return (
          <>
            <Dialog.Title>{t('confirm-title')}</Dialog.Title>
            <ConfirmForm
              owner="personal"
              security={known}
              onConfirmed={() => void security.refetch()}
            />
            <Dialog.Footer>
              <Button variant="ghost" size="lg" onClick={onClose}>
                {words('cancel')}
              </Button>
            </Dialog.Footer>
          </>
        );
      }}
    </QueryState>
  );
};

/**
 * The question whether to delete the workspace `?delete=` names, over the page: the page alone when
 * it names none they own, or one that wants its own sign-in first.
 */
export const DeleteWorkspace = () => {
  const [{ delete: asked, proved }, setLink] = useDeleteLink();
  const { data: person, isFetching } = useQuery(personQuery);

  const isTheirs =
    person?.canCreate === true &&
    person.organizations.some((mine) => mine.owner && !mine.signIn && mine.orgId === asked);

  const orgId = isTheirs ? asked : null;
  const close = () => void setLink(null);

  useEffect(() => {
    if (asked && person && !isFetching && !isTheirs) void setLink(null);
  }, [asked, isFetching, isTheirs, person, setLink]);

  return (
    <Dialog
      open={orgId !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Content className="max-h-dvh overflow-y-auto">
        {orgId && (
          <Steps
            key={orgId}
            orgId={orgId}
            proved={proved === true}
            onProved={() => void setLink({ proved: null })}
            onClose={close}
          />
        )}
      </Dialog.Content>
    </Dialog>
  );
};
