import type { SubscriptionInfo } from '@erxes/core-contract';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { UserAvatar } from '~/components/UserAvatar';

/** Whom a member of a closed workspace asks: its owners, each a click from an email. */
export const ClosedOwners = ({ owners }: Pick<SubscriptionInfo, 'owners'>) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'closed' });
  const label = useId();

  return (
    <div className="grid w-full max-w-72 gap-2 text-left">
      <h2 id={label} className="text-xs font-medium text-muted-foreground">
        {t('owners', { count: owners.length })}
      </h2>
      <ul aria-labelledby={label} className="grid divide-y rounded-lg border bg-card">
        {owners.map(({ id, fullName, email, avatarUrl }) => (
          <li key={id} className="flex min-w-0 items-center gap-3 p-3">
            <UserAvatar name={fullName || email || ''} src={avatarUrl} className="size-9" />
            <div className="grid min-w-0 text-sm">
              {fullName && <span className="truncate font-medium">{fullName}</span>}
              {email && (
                <a
                  href={`mailto:${email}`}
                  className="truncate text-muted-foreground hover:underline"
                >
                  {email}
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};
