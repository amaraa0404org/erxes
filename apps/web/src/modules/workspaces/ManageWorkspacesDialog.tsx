import { isApiError, messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField } from '~/modules/auth/components/AuthParts';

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
const useLinkForm = (onLinked: () => void) => {
  const [values, setValues] = useState(EMPTY);

  const set = (field: keyof typeof EMPTY) => (value: string) =>
    setValues((previous) => ({ ...previous, [field]: value }));

  const link = useMutation(
    orpc.personal.link.mutationOptions({
      onSuccess: () => {
        setValues(EMPTY);
        onLinked();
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
export const LinkForm = ({ onLinked }: { onLinked: () => void }) => {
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
