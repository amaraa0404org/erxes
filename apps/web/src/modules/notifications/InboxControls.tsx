import type { InboxWorkspace, NotificationSource } from '@erxes/core-contract';
import { IconInbox } from '@tabler/icons-react';
import { Badge, cn, IconTip, Select, Tabs } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { OrgLogoIcon } from '~/components/OrgLogoIcon';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import type { Show } from './feed';
import { CORE_INBOX } from './memberFeed';
import { Picture, usePluginIcon } from './pluginIcons';
import { shownCount, useInboxSources } from './useInbox';

const SHOWS: readonly Show[] = ['all', 'unread', 'important'];

/** All, Unread (with how many) and Important; the tabs reach the line under them. */
export const ShowTabs = ({
  show,
  unread,
  onChange,
}: {
  show: Show;
  unread: number;
  onChange: (show: Show) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  const labels = {
    all: t('all', 'All'),
    unread: t('unread', 'Unread'),
    important: t('important', 'Important'),
  };

  return (
    <Tabs value={show} onValueChange={onChange} className="flex self-stretch">
      <Tabs.List variant="flush" className="min-h-9 self-stretch">
        {SHOWS.map((value) => (
          <Tabs.Trigger key={value} value={value}>
            {labels[value]}
            {value === 'unread' && unread > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {shownCount(unread)}
              </span>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs>
  );
};

/** One of the strip's buttons: a picture with its unread count on the corner, named once picked. */
const StripButton = ({
  name,
  unread,
  picked,
  onPick,
  children,
}: {
  name: string;
  unread: number;
  picked: boolean;
  onPick: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  return (
    <IconTip label={name}>
      <button
        type="button"
        aria-pressed={picked}
        aria-label={
          unread
            ? t('named-unread', {
                name,
                shown: shownCount(unread),
                defaultValue: '{{name}}, {{shown}} unread',
              })
            : name
        }
        onClick={onPick}
        className={cn(
          'flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-medium outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-inset motion-reduce:transition-none',
          picked && 'bg-accent',
        )}
      >
        <span className="relative flex">
          {children}
          {unread > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-3xs leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
              {shownCount(unread)}
            </span>
          )}
        </span>
        {picked && <span className="max-w-32 truncate pl-0.5">{name}</span>}
      </button>
    </IconTip>
  );
};

/** The person's workspaces as pictures in a row: all of them, or the one picked. */
export const WorkspaceStrip = ({
  workspaces,
  picked,
  onPick,
}: {
  workspaces: InboxWorkspace[];
  picked?: string;
  onPick: (workspace: string | undefined) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });

  return (
    <fieldset
      aria-label={t('workspaces', 'Workspaces')}
      className="styled-scroll flex min-w-0 gap-0.5 overflow-x-auto px-1.5 py-1"
    >
      <StripButton
        name={t('all', 'All')}
        unread={0}
        picked={!picked}
        onPick={() => onPick(undefined)}
      >
        <IconInbox className="size-5 text-muted-foreground" />
      </StripButton>
      {workspaces.map(({ orgId, name, logoUrl, unread }) => (
        <StripButton
          key={orgId}
          name={name}
          unread={unread}
          picked={picked === orgId}
          onPick={() => onPick(orgId)}
        >
          <WorkspaceBadge name={name} logoUrl={logoUrl} orgId={orgId} size="lg" />
        </StripButton>
      ))}
    </fieldset>
  );
};

/** An inbox's name: erxes', or its plugin's. */
export const sourceName = ({ source, name }: NotificationSource) =>
  source === CORE_INBOX ? 'erxes' : (name ?? source);

export const SourceIcon = ({
  inbox: { source, icon },
  className,
}: {
  inbox: NotificationSource;
  className?: string;
}) => {
  const pluginIcon = usePluginIcon();

  return (
    <Picture
      of={source === CORE_INBOX ? OrgLogoIcon : pluginIcon(source, icon)}
      className={className}
    />
  );
};

/** Every inbox: none picked. Not a plugin name, which starts with a letter. */
const EVERY = '*';

/** Which of a workspace's inboxes shows: all of them, erxes' own or one plugin's. */
export const SourceSelect = ({
  orgId,
  source,
  onChange,
}: {
  orgId: string;
  source?: string;
  onChange: (source: string | undefined) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const sources = useInboxSources(orgId);
  const picked = sources.find((inbox) => inbox.source === source);
  const every = t('all-inboxes', 'All inboxes');

  // erxes' own inbox alone leaves nothing to pick.
  if (sources.length < 2) return null;

  return (
    <Select
      value={picked?.source ?? EVERY}
      onValueChange={(next) => onChange(next === EVERY ? undefined : next)}
    >
      <Select.Trigger variant="flat" aria-label={t('inbox', 'Inbox')} className="w-auto max-w-40">
        <Select.Value>
          <span className="flex min-w-0 items-center gap-2">
            {picked ? (
              <SourceIcon inbox={picked} className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <IconInbox className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{picked ? sourceName(picked) : every}</span>
          </span>
        </Select.Value>
      </Select.Trigger>
      <Select.Content align="end" className="min-w-52">
        <Select.Item value={EVERY}>
          <IconInbox className="size-4 shrink-0 text-muted-foreground" />
          {every}
        </Select.Item>
        <Select.Separator />
        {sources.map((inbox) => (
          <Select.Item key={inbox.source} value={inbox.source}>
            <SourceIcon inbox={inbox} className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{sourceName(inbox)}</span>
            {inbox.unread > 0 && (
              <Badge size="sm" className="ml-auto">
                {shownCount(inbox.unread)}
              </Badge>
            )}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
