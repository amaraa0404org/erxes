import { AVATAR_MAX_BYTES, AvatarContentType } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconCamera, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Spinner, useToast } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

const ACCEPT = AvatarContentType.options.join(',');

const useAvatarActions = () => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const client = useQueryClient();

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const contentType = AvatarContentType.safeParse(file.type);

      if (!contentType.success) throw new Error(t('avatarInvalidType'));

      if (file.size === 0 || file.size > AVATAR_MAX_BYTES) throw new Error(t('avatarTooLarge'));

      const { token, upload: target } = await orpc.personal.avatarUpload.call({
        contentType: contentType.data,
        size: file.size,
      });

      const response = await fetch(target.url, {
        method: target.method,
        headers: target.headers,
        body: file,
      });

      if (!response.ok) throw new Error(t('avatarUploadFailed'));

      return orpc.personal.avatarComplete.call({ token });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: orpc.personal.get.key() });
      toast({ title: t('avatarUpdated') });
    },
    onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
  });

  const remove = useMutation(
    orpc.personal.avatarRemove.mutationOptions({
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: orpc.personal.get.key() });
        toast({ title: t('avatarRemoved') });
      },
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return { upload, remove };
};

/** Uploads or removes the person's profile picture across every linked workspace. */
export const AvatarUploader = ({ avatarUrl }: { avatarUrl: string | null }) => {
  const { t } = useTranslation('personal');
  const inputRef = useRef<HTMLInputElement>(null);
  const { upload, remove } = useAvatarActions();
  const busy = upload.isPending || remove.isPending;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';

          if (file) upload.mutate(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {upload.isPending ? <Spinner size="sm" /> : <IconCamera />}
        {avatarUrl ? t('changePhoto') : t('uploadPhoto')}
      </Button>
      {avatarUrl && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          tone="muted"
          disabled={busy}
          onClick={() => remove.mutate()}
        >
          {remove.isPending ? <Spinner size="sm" /> : <IconTrash />}
          {t('removePhoto')}
        </Button>
      )}
    </div>
  );
};
