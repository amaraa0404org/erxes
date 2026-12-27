import type { DeletedWorkspace, PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, cn } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { personLiveOptions } from '~/lib/live';
import { paths } from '~/lib/paths';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { signedInFirst } from '../workspaces';
import { PlacesFull } from './PlacesFull';
import { daysUntil, type Owned, RESTORE_DAYS, useDayThere } from './useLastDay';
import { useRestoreWorkspace } from './useRestoreWorkspace';

type OwnDeleted = DeletedWorkspace & { owned: Owned };

/** The person as the lists show them, read again when their workspaces change. */
export const personQuery = orpc.personal.get.queryOptions({
  retry: false,
  staleTime: 60_000,
  ...personLiveOptions(['workspaces']),
});

const RestoreButton = ({
  person,
  workspace: {
    orgId,
    name,
    owned: { signIn },
  },
  onRestored,
}: {
  person: PersonalIdentity;
  workspace: OwnDeleted;
  onRestored?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const [full, setFull] = useState(false);
  const restore = useRestoreWorkspace({ onRestored, onFull: () => setFull(true) });

  if (signIn)
    return (
      <a
        href={signedInFirst(signIn, paths.personal.workspaces)}
        aria-label={t('restore-name', { name })}
        className={buttonVariants({ variant: 'outline' })}
      >
        <IconArrowBackUp />
        {t('restore')}
      </a>
    );

  return (
    <>
      <Button
        variant="outline"
        pending={restore.isPending || restore.isSuccess}
        aria-label={t('restore-name', { name })}
        onClick={() =>
          person.ownedWorkspaces >= person.workspaceLimit
            ? setFull(true)
            : restore.mutate({ organizationId: orgId })
        }
      >
        <IconArrowBackUp />
        {t('restore')}
      </Button>
      <PlacesFull person={person} name={name} open={full} onClose={() => setFull(false)} />
    </>
  );
};

/** How much of its time is left. */
const DaysLeft = ({ owned: { purgeAt, timezone } }: { owned: Owned }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const dayThere = useDayThere();
  const left = Math.min(100, Math.round((daysUntil(purgeAt) / RESTORE_DAYS) * 100));

  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden
        className="flex h-1 w-10 shrink-0 sm:w-16 overflow-hidden rounded-full bg-border"
      >
        <span className="w-(--left) rounded-full bg-success/70" style={{ '--left': `${left}%` }} />
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {t('until', { date: dayThere(purgeAt, timezone) })}
      </span>
    </span>
  );
};

const Row = ({
  person,
  workspace,
  onRestored,
}: {
  person: PersonalIdentity;
  workspace: OwnDeleted;
  onRestored?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { t: words } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const dayThere = useDayThere();
  const { name, logoUrl, owned } = workspace;

  return (
    <li className="flex flex-wrap items-center gap-3 p-3 sm:px-4">
      <span className="opacity-50 grayscale">
        <WorkspaceBadge name={name} logoUrl={logoUrl} size="xl" />
      </span>
      <span className="grid min-w-40 flex-1 gap-1">
        <span className="truncate text-sm font-medium text-muted-foreground">{name}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {owned.restorable ? (
            <DaysLeft owned={owned} />
          ) : (
            <span>{t('gone-on', { date: dayThere(owned.purgeAt, owned.timezone) })}</span>
          )}
          {owned.deletedBy && <span>{t('by', { name: owned.deletedBy })}</span>}
          {owned.restorable && owned.signIn && (
            <span>{words('signs-in-with', { label: owned.signIn.label })}</span>
          )}
        </span>
        {owned.reason && (
          <span className="text-xs whitespace-pre-line wrap-anywhere">{owned.reason}</span>
        )}
      </span>
      {owned.restorable && (
        <RestoreButton person={person} workspace={workspace} onRestored={onRestored} />
      )}
    </li>
  );
};

/** The workspaces they own that are deleted, each with its last day; nothing when there are none. */
export const DeletedWorkspaces = ({
  only,
  className,
  onRestored,
}: {
  /** Of this one, on its own page. */
  only?: string;
  className?: string;
  onRestored?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { data: person } = useQuery(personQuery);

  const rows = (person?.deleted ?? []).flatMap(({ owned, ...workspace }) =>
    owned && (!only || only === workspace.orgId) ? [{ ...workspace, owned }] : [],
  );

  if (!person || !rows.length) return null;

  return (
    <section className="grid gap-2">
      {!only && <h2 className="text-sm font-medium text-muted-foreground">{t('deleted')}</h2>}
      <ul className={cn('divide-y overflow-hidden rounded-lg border', className)}>
        {rows.map((workspace) => (
          <Row
            key={workspace.orgId}
            person={person}
            workspace={workspace}
            onRestored={onRestored}
          />
        ))}
      </ul>
    </section>
  );
};
