import type { PersonalIdentity, PersonalSession } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { IconDeviceDesktop, IconDeviceMobile, IconDevices } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, RelativeDateDisplay, useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { deviceOf } from '~/lib/device';
import { ProfileCard } from './ProfileSection';

const SessionRow = ({ session, method }: { session: PersonalSession; method?: string }) => {
  const { t } = useTranslation('personal');
  const { toast } = useToast();
  const client = useQueryClient();
  const { id, current, userAgent, ipAddress, updatedAt } = session;
  const DeviceIcon = /Mobi|Android/.test(userAgent ?? '') ? IconDeviceMobile : IconDeviceDesktop;

  const end = useMutation(
    orpc.personal.endSession.mutationOptions({
      onSuccess: () => client.invalidateQueries({ queryKey: orpc.personal.key() }),
      onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    }),
  );

  return (
    <li className="flex items-center gap-3 py-3 text-sm">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <DeviceIcon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{deviceOf(userAgent)}</span>
          {current && (
            <Badge variant="success" size="sm">
              {t('thisDevice')}
            </Badge>
          )}
          {method && (
            <Badge variant="muted" size="sm">
              {method}
            </Badge>
          )}
        </div>
        <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground tabular-nums">
          {ipAddress && <span>{ipAddress} ·</span>}
          <RelativeDateDisplay value={updatedAt} render={<span />}>
            <RelativeDateDisplay.Value value={updatedAt} />
          </RelativeDateDisplay>
        </p>
      </div>
      {!current && (
        <Button
          variant="outline"
          size="sm"
          pending={end.isPending}
          onClick={() => end.mutate({ id })}
        >
          {t('signOut')}
        </Button>
      )}
    </li>
  );
};

/** The browsers this person is signed in on, each with a way to sign it out. */
export const SessionsCard = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const sessions = useQuery(orpc.personal.sessions.queryOptions());

  return (
    <ProfileCard icon={IconDevices} title={t('devices')}>
      <QueryState query={sessions} className="py-4">
        {(rows) => (
          <ul className="divide-y divide-border/70 border-t border-border/70">
            {rows.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                method={person.methods.find(({ id }) => id === session.method)?.label}
              />
            ))}
          </ul>
        )}
      </QueryState>
    </ProfileCard>
  );
};
