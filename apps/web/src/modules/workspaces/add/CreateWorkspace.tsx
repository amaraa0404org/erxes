import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { localTimeZone } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField, AuthForm, ErrorLine, SubmitButton } from '~/modules/auth/components/AuthParts';
import { previewNamesState } from '~/modules/auth/components/previewNames';

/** Names a new workspace and opens it once it exists. */
export const CreateWorkspace = ({ onOpen }: { onOpen: (orgId: string) => void }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'add' });
  const setPreview = useSetAtom(previewNamesState);
  const [name, setName] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const create = useMutation(
    orpc.personal.create.mutationOptions({ onSuccess: ({ orgId }) => onOpen(orgId) }),
  );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (name.trim()) create.mutate({ name: name.trim(), timezone: localTimeZone() });
  };

  return (
    <AuthForm onSubmit={submit} className="grid gap-4">
      <AuthField
        label={t('name')}
        value={name}
        onChange={(value) => {
          setName(value);
          setPreview((names) => ({ ...names, workspace: value }));
        }}
        autoComplete="organization"
        placeholder={t('name-example')}
        error={submitted && !name.trim() && t('name-required')}
      />
      <ErrorLine error={create.error} />
      <SubmitButton pending={create.isPending || create.isSuccess}>{t('create')}</SubmitButton>
    </AuthForm>
  );
};
