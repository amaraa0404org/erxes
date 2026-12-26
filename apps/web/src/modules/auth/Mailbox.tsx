import { IconExternalLink, IconMail } from '@tabler/icons-react';
import { Button, buttonVariants } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useAuthWords } from './useAuthWords';

const MAILBOXES = [
  { label: 'Gmail', href: 'https://mail.google.com/', hosts: ['gmail.com', 'googlemail.com'] },
  {
    label: 'Outlook',
    href: 'https://outlook.live.com/mail/',
    hosts: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'],
  },
  { label: 'Yahoo Mail', href: 'https://mail.yahoo.com/', hosts: ['yahoo.com', 'ymail.com'] },
  { label: 'iCloud Mail', href: 'https://www.icloud.com/mail/', hosts: ['icloud.com', 'me.com'] },
];

/** Whose address it is, and what can be done with it. */
export const EmailRow = ({ email, children }: { email: string; children?: ReactNode }) => (
  <div className="flex min-h-12 items-center gap-3 rounded-lg border bg-muted/40 py-1.5 pr-1.5 pl-3">
    <IconMail aria-hidden className="size-4 shrink-0 text-primary-text" />
    <span className="min-w-0 flex-1 truncate text-sm font-medium">{email}</span>
    {children}
  </div>
);

/** The address a code went to, and a way to open its mailbox or to type another one. */
export const Mailbox = ({ email, onChange }: { email: string; onChange: () => void }) => {
  const { t } = useAuthWords();
  const host = email.split('@').at(-1)?.toLowerCase() ?? '';
  const mailbox = MAILBOXES.find(({ hosts }) => hosts.includes(host));

  return (
    <div className="grid gap-2">
      <EmailRow email={email}>
        <Button variant="ghost" size="lg" onClick={onChange}>
          {t('change', 'Change')}
        </Button>
      </EmailRow>
      {mailbox && (
        <a
          href={mailbox.href}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline', size: 'lg' })}
        >
          <IconExternalLink />
          {t('open-mailbox', 'Open {{mailbox}}', { mailbox: mailbox.label })}
        </a>
      )}
    </div>
  );
};
