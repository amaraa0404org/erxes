import { isApiError, messageOf, orpc } from '@erxes/core-contract/client';
import { IconUnlink } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  buttonVariants,
  Dialog,
  forgetWorkspaceStorage,
  Spinner,
  useConfirm,
  useToast,
} from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField } from '~/modules/auth/components/AuthParts';
import { WorkspaceBadge } from './WorkspaceBadge';
import {
  type Workspace,
  type Workspaces,
  type WorkspaceState,
  workspaceAddress,
  workspacesQuery,
} from './workspaces';

const EMPTY = { email: '', password: '', currentPassword: '', organizationId: '', code: '' };

/** Why core refused a link, in words for the member; null leaves the server's message. */
const useLinkError = () => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });

  return (error: Error) => {
    if (isApiError(error, 'WRONG_PASSWORD'))
      return t('wrong-current', 'Your password here is wrong.');

    if (isApiError(error, 'INVALID_CREDENTIALS')) {
      return t('wrong-other', 'That email and password don’t sign in to an active member there.');
    }

    if (isApiError(error, 'ALREADY_LINKED')) {
      return t('already-linked', 'That member is already linked to another person.');
    }

    if (isApiError(error, 'SIGN_IN_UNAVAILABLE')) {
      return t('sso', 'A member who signs in through a company directory can’t be linked yet.');
    }

    return messageOf(error);
  };
};

/** The link form's fields, the call, and which extra fields core asked for. */
const useLinkForm = (onLinked: (workspaces: Workspaces) => void) => {
  const [values, setValues] = useState(EMPTY);

  const set = (field: keyof typeof EMPTY) => (value: string) =>
    setValues((previous) => ({ ...previous, [field]: value }));

  const link = useMutation(
    orpc.workspaces.link.mutationOptions({
      onSuccess: (workspaces) => {
        setValues(EMPTY);
        onLinked(workspaces);
      },
    }),
  );

  const needsOrganization =
    Boolean(values.organizationId) || isApiError(link.error, 'ORGANIZATION_REQUIRED');

  const needsCode =
    Boolean(values.code) ||
    isApiError(link.error, 'TWO_FACTOR_REQUIRED') ||
    isApiError(link.error, 'WRONG_CODE');

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    link.mutate({
      email: values.email,
      password: values.password,
      currentPassword: values.currentPassword,
      organizationId: values.organizationId.trim() || undefined,
      code: values.code.trim() || undefined,
    });
  };

  const ready = Boolean(values.email && values.password && values.currentPassword);

  return { values, set, link, needsOrganization, needsCode, onSubmit, ready };
};

/** Proves both members, then links the other organisation to this session. */
const LinkForm = ({ onLinked }: { onLinked: (workspaces: Workspaces) => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const explain = useLinkError();

  const { values, set, link, needsOrganization, needsCode, onSubmit, ready } =
    useLinkForm(onLinked);

  return (
    <form className="grid gap-4" onSubmit={onSubmit} noValidate>
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{t('link-title', 'Link another workspace')}</h3>
        <p className="text-xs text-muted-foreground">
          {t(
            'link-help',
            'Sign in as your member there. Each workspace keeps its own role, password and data.',
          )}
        </p>
      </div>
      <AuthField
        label={t('other-email', 'Email in that workspace')}
        type="email"
        autoComplete="off"
        value={values.email}
        onChange={set('email')}
      />
      <AuthField
        label={t('other-password', 'Password in that workspace')}
        type="password"
        autoComplete="off"
        value={values.password}
        onChange={set('password')}
      />
      {needsOrganization && (
        <AuthField
          label={t('organization-id', 'Workspace ID')}
          value={values.organizationId}
          onChange={set('organizationId')}
          hint={t(
            'organization-id-hint',
            'That email is in several workspaces: ask an admin there for its ID.',
          )}
        />
      )}
      {needsCode && (
        <AuthField
          label={t('other-code', 'Authenticator code for that workspace')}
          code="digits"
          autoComplete="one-time-code"
          value={values.code}
          onChange={set('code')}
        />
      )}
      <AuthField
        label={t('current-password', 'Your password here')}
        type="password"
        autoComplete="current-password"
        value={values.currentPassword}
        onChange={set('currentPassword')}
      />
      {link.error &&
        !isApiError(link.error, 'ORGANIZATION_REQUIRED') &&
        !isApiError(link.error, 'TWO_FACTOR_REQUIRED') && (
          <p role="alert" className="text-sm text-destructive-text">
            {explain(link.error)}
          </p>
        )}
      <Button type="submit" disabled={!ready || link.isPending}>
        {link.isPending && <Spinner size="sm" />}
        {t('link', 'Link workspace')}
      </Button>
    </form>
  );
};

const LinkedList = ({
  linked,
  onUnlinked,
}: {
  linked: Workspace[];
  onUnlinked: (workspaces: Workspaces, orgId: string) => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const unlink = useMutation(
    orpc.workspaces.unlink.mutationOptions({
      onSuccess: (workspaces, { organizationId }) => onUnlinked(workspaces, organizationId),
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  if (!linked.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('none-linked', 'No other workspace is linked yet.')}
      </p>
    );
  }

  return (
    <ul aria-label={t('linked', 'Linked workspaces')} className="divide-y rounded-lg border">
      {linked.map((workspace) => (
        <li key={workspace.orgId} className="flex items-center gap-3 p-2 text-sm">
          <WorkspaceBadge name={workspace.name} />
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-medium">{workspace.name}</span>
            <span className="truncate text-xs text-muted-foreground">{workspace.role}</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={unlink.isPending}
            aria-label={t('unlink-named', 'Unlink {{name}}', { name: workspace.name })}
            onClick={() =>
              void confirm({
                message: t(
                  'unlink-confirm',
                  'Unlink {{name}}? You stay a member there and can sign in to it on its own.',
                  { name: workspace.name },
                ),
                options: { okLabel: t('unlink', 'Unlink'), variants: { ok: 'destructive' } },
              }).then(() => unlink.mutate({ organizationId: workspace.orgId }))
            }
          >
            <IconUnlink />
            {t('unlink', 'Unlink')}
          </Button>
        </li>
      ))}
    </ul>
  );
};

/**
 * Link and unlink organisations. Only the home organisation's tab does it, since only its
 * session can prove the person; another tab points there.
 */
export const ManageWorkspacesDialog = ({
  open,
  onOpenChange,
  state,
  atHome,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: WorkspaceState;
  atHome: boolean;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const client = useQueryClient();
  const { toast } = useToast();
  const home = state.organizations.find(({ orgId }) => orgId === state.homeOrgId);
  const linked = state.organizations.filter(({ orgId }) => orgId !== state.homeOrgId);

  const update = (workspaces: Workspaces) =>
    client.setQueryData(workspacesQuery.queryKey, workspaces);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content className="sm:max-w-md">
        <Dialog.HeaderCombined
          title={t('manage-title', 'Linked workspaces')}
          description={t(
            'manage-description',
            'Open every workspace you belong to with one sign-in. Each keeps its own permissions.',
          )}
        />
        {atHome ? (
          <div className="grid gap-6">
            <LinkedList
              linked={linked}
              onUnlinked={(workspaces, orgId) => {
                forgetWorkspaceStorage(orgId);
                update(workspaces);
                toast({ title: t('unlinked', 'Unlinked') });
              }}
            />
            <LinkForm
              onLinked={(workspaces) => {
                update(workspaces);
                toast({ title: t('linked-done', 'Workspace linked') });
              }}
            />
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <p className="text-muted-foreground">
              {t('from-home', 'Link and unlink workspaces from your home workspace, {{name}}.', {
                name: home?.name ?? '',
              })}
            </p>
            <a href={workspaceAddress(state.homeOrgId)} className={buttonVariants()}>
              {t('open-home', 'Open {{name}}', { name: home?.name ?? '' })}
            </a>
          </div>
        )}
      </Dialog.Content>
    </Dialog>
  );
};
