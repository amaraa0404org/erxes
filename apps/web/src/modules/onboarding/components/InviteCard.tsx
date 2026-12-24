import { IconChevronRight, IconUserPlus } from '@tabler/icons-react';
import { Button, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EmailChipsField } from '~/modules/invite/EmailChipsField';
import { useEmailChips } from '~/modules/invite/useEmailChips';
import { useInviteEmails } from '~/modules/invite/useInviteEmails';

export const InviteCard = () => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const chips = useEmailChips();
  const invite = useInviteEmails(chips);

  const send = () => {
    const emails = chips.collect();

    if (emails?.length) invite.mutate({ emails });
  };

  return (
    <details open className="group rounded-2xl border bg-background">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
        <IconUserPlus className="size-4 text-muted-foreground" />
        <span className="flex-1">{t('title')}</span>
        <IconChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
      </summary>
      <div className="flex flex-col gap-2 px-4 pb-4">
        <EmailChipsField chips={chips} label={t('title')} />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={send}
          disabled={invite.isPending || chips.empty}
        >
          {invite.isPending && <Spinner size="sm" />}
          {t('send')}
        </Button>
      </div>
    </details>
  );
};
