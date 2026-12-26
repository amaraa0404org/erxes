import { IconChevronRight, IconUserPlus } from '@tabler/icons-react';
import { Button, PeopleInput, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useInvite } from '~/modules/invite/useInvite';
import { useInvitees } from '~/modules/invite/useInvitees';

export const InviteCard = () => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const people = useInvitees();
  const invite = useInvite(people);

  const send = () => {
    const invitees = people.collect();

    if (invitees?.length) invite.mutate({ invitees });
  };

  return (
    <details open className="group rounded-2xl border bg-background">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
        <IconUserPlus className="size-4 text-muted-foreground" />
        <span className="flex-1">{t('title')}</span>
        <IconChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
      </summary>
      <div className="flex flex-col gap-2 px-4 pb-4">
        <PeopleInput {...people.field} aria-label={t('title')} />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={send}
          disabled={invite.isPending || people.empty}
        >
          {invite.isPending && <Spinner size="sm" />}
          {t('send')}
        </Button>
      </div>
    </details>
  );
};
