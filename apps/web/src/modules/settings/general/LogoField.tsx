import { AvatarContentType, type Organization } from '@erxes/core-contract';
import { IconPhotoUp, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Label, Spinner, useToast } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { uploadErrorMessage, uploadFile } from '~/lib/files';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { useSaveOrganization } from './useSaveOrganization';

/** The organisation's logo, saved as soon as it is picked or removed. */
export const LogoField = ({
  organization: { name, logoUrl },
  disabled,
}: {
  organization: Organization;
  disabled: boolean;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'general' });
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSaveOrganization();

  const upload = useMutation({
    // Public: the person's other workspaces and signed-out pages show it too.
    mutationFn: (file: File) => uploadFile(file, { public: true }),
    onSuccess: ({ publicUrl }) => save.mutate({ logoUrl: publicUrl }),
    onError: (error) => toast({ variant: 'destructive', title: uploadErrorMessage(error) }),
  });

  const busy = upload.isPending || save.isPending;

  return (
    <div className="flex flex-col gap-2">
      <Label>{t('logo', 'Logo')}</Label>
      <div className="flex items-center gap-3">
        <WorkspaceBadge name={name} logoUrl={logoUrl} size="logo" />
        {!disabled && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept={AvatarContentType.options.join(',')}
              aria-label={t('logo', 'Logo')}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];

                event.target.value = '';

                if (file) upload.mutate(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {busy ? <Spinner size="sm" /> : <IconPhotoUp />}
              {logoUrl ? t('change-logo', 'Change') : t('upload-logo', 'Upload')}
            </Button>
            {logoUrl && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => save.mutate({ logoUrl: null })}
              >
                <IconTrash />
                {t('remove-logo', 'Remove')}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
