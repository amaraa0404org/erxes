import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconUserCheck } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, buttonVariants, useConfirm } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { ErrorLine } from '~/modules/auth/components/AuthParts';
import { methodAddress } from '~/modules/auth/signInFlow';
import { ProfileCard } from './ProfileSection';

type Method = PersonalIdentity['methods'][number];

/** Google and the like: which account of it signs in here, connected or let go. */
const MethodRow = ({ method }: { method: Method }) => {
  const { t } = useTranslation('personal');
  const { confirm } = useConfirm();
  const client = useQueryClient();
  const { id, label, email } = method;

  const disconnect = useMutation(
    orpc.personal.disconnectMethod.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.personal.key() }),
    }),
  );

  const ask = () =>
    void confirm({
      message: t('confirmDisconnect', { name: label }),
      options: { description: t('methodDisconnectHelp', { label }), okLabel: t('disconnect') },
    }).then(() => disconnect.mutate({ method: id }));

  return (
    <li className="grid gap-2 py-3">
      <div className="flex items-center gap-3">
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-medium">{label}</span>
          <span className="truncate text-xs text-muted-foreground">
            {email ?? t('methodNotConnected')}
          </span>
        </span>
        {email ? (
          <Button variant="outline" size="sm" disabled={disconnect.isPending} onClick={ask}>
            {t('disconnect')}
          </Button>
        ) : (
          <a
            href={`${methodAddress(id)}?connect=1&next=${encodeURIComponent(paths.personal.security)}`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('connect')}
          </a>
        )}
      </div>
      <ErrorLine error={disconnect.error} />
    </li>
  );
};

/** The other ways this person signs in; nothing on a server that has none. */
export const SignInMethodsCard = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  // Connecting comes back here with what went wrong, when something did.
  const [problem] = useQueryState('problem');

  if (!person.methods.length) return null;

  return (
    <ProfileCard icon={IconUserCheck} title={t('methods')} description={t('methodsHelp')}>
      {problem && (
        <p role="alert" className="pb-2 text-sm text-destructive-text">
          {problem}
        </p>
      )}
      <ul className="divide-y border-t border-border/70">
        {person.methods.map((method) => (
          <MethodRow key={method.id} method={method} />
        ))}
      </ul>
    </ProfileCard>
  );
};
