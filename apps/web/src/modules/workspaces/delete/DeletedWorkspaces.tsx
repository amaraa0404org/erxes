import type { DeletedWorkspace, PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, cn } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { personLiveOptions } from '~/lib/live';
import { paths } from '~/lib/paths';
import { ContactHostButton } from '~/modules/plan/ContactHostButton';
import { WorkspaceBadge } from '../WorkspaceBadge';
import { signedInFirst } from '../workspaces';
import { PlacesFull } from './PlacesFull';
import { type Owned, shareLeft, useDayThere } from './useLastDay';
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
const DaysLeft = ({ owned }: { owned: Owned }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { purgeAt, timezone } = owned;
  const dayThere = useDayThere();

  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden
        className="flex h-1 w-10 shrink-0 sm:w-16 overflow-hidden rounded-full bg-border"
      >
        <span
          className="w-(--left) rounded-full bg-success/70"
          style={{ '--left': `${shareLeft(owned)}%` }}
        />
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {t('until', { date: dayThere(purgeAt, timezone) })}
      </span>
    </span>
  );
};

/** What its owners see of it: until when, by whom, and why if the server did it. */
const Details = ({ owned }: { owned: Owned }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { t: words } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const dayThere = useDayThere();

  return (
    <>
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
    </>
  );
};

const Row = ({
  person,
  workspace: { owned, ...workspace },
  onRestored,
}: {
  person: PersonalIdentity;
  workspace: DeletedWorkspace;
  onRestored?: () => void;
}) => (
  <li className="flex flex-wrap items-center gap-3 p-3 sm:px-4">
    <span className="opacity-50 grayscale">
      <WorkspaceBadge name={workspace.name} logoUrl={workspace.logoUrl} size="xl" />
    </span>
    <span className="grid min-w-40 flex-1 gap-1">
      <span className="truncate text-sm font-medium text-muted-foreground">{workspace.name}</span>
      {owned && <Details owned={owned} />}
    </span>
    {owned?.restorable && (
      <RestoreButton person={person} workspace={{ ...workspace, owned }} onRestored={onRestored} />
    )}
    {owned && !owned.restorable && person.contactHost && (
      <ContactHostButton
        extension={person.contactHost}
        orgId={workspace.orgId}
        name={workspace.name}
      />
    )}
  </li>
);

/** The workspaces they own that are deleted, each with its last day; nothing when there are none. */
export const DeletedWorkspaces = ({
  only,
  all = false,
  className,
  onRestored,
}: {
  /** Of this one, on its own page. */
  only?: string;
  /** The names of the others they worked in, too. */
  all?: boolean;
  className?: string;
  onRestored?: () => void;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const { data: person } = useQuery(personQuery);

  const rows = (person?.deleted ?? []).filter(
    ({ orgId, owned }) => (all || owned) && (!only || only === orgId),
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
