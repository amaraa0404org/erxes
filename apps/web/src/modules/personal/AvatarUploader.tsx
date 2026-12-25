import { AVATAR_MAX_BYTES, AvatarContentType, type PersonalIdentity } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconCamera, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu, Spinner, useToast } from 'erxes-ui';
import { type ComponentProps, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ProfileAvatar } from './ProfileAvatar';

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

/** The person's photo as a button, with a camera on its corner; a spinner while it changes. */
const PhotoButton = ({
  person: { fullName, email, avatarUrl },
  busy,
  ...props
}: Omit<ComponentProps<'button'>, 'type' | 'className' | 'children'> & {
  person: PersonalIdentity;
  busy: boolean;
}) => {
  const { t } = useTranslation('personal');

  return (
    <button
      {...props}
      type="button"
      disabled={busy}
      aria-label={avatarUrl ? t('changePhoto') : t('uploadPhoto')}
      className="group/photo relative shrink-0 cursor-pointer rounded-full outline-none focus-visible:shadow-focus disabled:cursor-default"
    >
      <ProfileAvatar fullName={fullName} email={email} avatarUrl={avatarUrl} size="xl" />
      <span
        aria-hidden
        className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors group-hover/photo:text-primary-text"
      >
        {busy ? <Spinner size="sm" /> : <IconCamera className="size-4" />}
      </span>
    </button>
  );
};

/** The person's photo, which is also the button that changes it; one they uploaded can go too. */
export const AvatarUploader = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const inputRef = useRef<HTMLInputElement>(null);
  const { upload, remove } = useAvatarActions();
  const busy = upload.isPending || remove.isPending;
  const choose = () => inputRef.current?.click();

  return (
    <>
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
      {person.avatarUrl ? (
        <DropdownMenu>
          <DropdownMenu.Trigger render={<PhotoButton person={person} busy={busy} />} />
          <DropdownMenu.Content align="start">
            <DropdownMenu.Item onClick={choose}>
              <IconCamera />
              {t('changePhoto')}
            </DropdownMenu.Item>
            <DropdownMenu.Item variant="destructive" onClick={() => remove.mutate()}>
              <IconTrash />
              {t('removePhoto')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu>
      ) : (
        <PhotoButton person={person} busy={busy} onClick={choose} />
      )}
    </>
  );
};
