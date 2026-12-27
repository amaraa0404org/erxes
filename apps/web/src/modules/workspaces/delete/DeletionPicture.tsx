import type { Deletion } from '@erxes/core-contract';
import {
  IconArrowBackUp,
  IconFile,
  IconPuzzle,
  IconTrash,
  IconTrashX,
  IconUser,
  IconUsers,
  type Icon,
} from '@tabler/icons-react';
import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { sizeLabel } from '~/modules/assistant/attachments';
import { daysUntil, useDayThere } from './useLastDay';

const Count = ({
  icon: CountIcon,
  label,
  value,
  more,
}: {
  icon: Icon;
  label: string;
  value: string;
  more?: string;
}) => (
  <li className="grid content-start gap-1 rounded-lg bg-muted/60 p-3">
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <CountIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
    <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
      <span className="text-lg leading-6 font-semibold">{value}</span>
      {more && <span className="text-xs text-muted-foreground">{more}</span>}
    </span>
  </li>
);

/** What goes with the workspace, each a number. */
export const DeletionCounts = ({ deletion }: { deletion: Deletion }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const format = useFormat();
  const { people, contacts, files, plugins } = deletion;

  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Count icon={IconUsers} label={t('people')} value={format.count(people)} />
      <Count
        icon={IconUser}
        label={t('contacts')}
        value={format.count(contacts.count, contacts.capped)}
      />
      <Count
        icon={IconFile}
        label={t('files')}
        value={format.count(files.count)}
        more={files.bytes ? sizeLabel(files.bytes) : undefined}
      />
      <Count icon={IconPuzzle} label={t('plugins')} value={format.count(plugins)} />
    </ul>
  );
};

const Dot = ({ icon: DotIcon, end = false }: { icon: Icon; end?: boolean }) => (
  <span
    className={cn(
      'flex size-8 shrink-0 items-center justify-center rounded-full',
      end ? 'bg-destructive/15 text-destructive-text' : 'bg-muted text-muted-foreground',
    )}
  >
    <DotIcon className="size-4" />
  </span>
);

const Day = ({ day, label, end = false }: { day: string; label: string; end?: boolean }) => (
  <li className={cn('grid shrink-0 gap-0.5', end && 'text-right')}>
    <span className="text-sm leading-4 font-medium tabular-nums">{day}</span>
    <span className="text-xs text-muted-foreground">{label}</span>
  </li>
);

/** From today, over the days it can be brought back, to the day it is gone. */
export const DeletionDays = ({ deletion: { purgeAt, timezone } }: { deletion: Deletion }) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'delete' });
  const dayThere = useDayThere();

  return (
    <div className="grid gap-2">
      <div aria-hidden className="flex items-center gap-3">
        <Dot icon={IconTrash} />
        <span className="h-1.5 flex-1 rounded-full bg-success/70" />
        <Dot icon={IconTrashX} end />
      </div>
      <ol className="flex items-start justify-between gap-3">
        <Day day={t('today')} label={t('closed')} />
        <li className="flex items-center gap-1.5 text-xs leading-4 font-medium text-success-text">
          <IconArrowBackUp aria-hidden className="size-4 shrink-0" />
          {t('days', { count: daysUntil(purgeAt) })}
        </li>
        <Day day={dayThere(purgeAt, timezone)} label={t('gone')} end />
      </ol>
    </div>
  );
};
