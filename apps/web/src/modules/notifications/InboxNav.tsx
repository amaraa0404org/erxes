import type { InboxWorkspace, NotificationSource } from '@erxes/core-contract';
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IconInbox } from '@tabler/icons-react';
import { cn, useSortList } from 'erxes-ui';
import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { usePointerSortSensors } from '~/lib/sortSensors';
import { WorkspaceBadge } from '~/modules/workspaces/WorkspaceBadge';
import { SourceIcon, sourceName } from './InboxControls';
import { CORE_INBOX } from './memberFeed';
import { shownCount, useInboxOrder, useInboxSources } from './useInbox';
import { useInboxAddress } from './useInboxAddress';

/** One line of the navigation: a picture, a name and how many are unread. */
const NavLink = ({
  to,
  active,
  name,
  unread,
  nested,
  onClick,
  children,
}: {
  to: string;
  active: boolean;
  name: string;
  unread: number;
  /** An inbox under its workspace. */
  nested?: boolean;
  onClick?: (event: React.MouseEvent) => void;
  children: ReactNode;
}) => (
  <Link
    to={to}
    aria-current={active ? 'page' : undefined}
    onClick={onClick}
    className={cn(
      'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/70',
      nested && 'ml-4.5',
      active && 'bg-accent font-medium',
    )}
  >
    {children}
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {unread > 0 && (
      <span
        className={cn(
          'shrink-0 rounded-full px-1.5 py-0.5 text-2xs leading-none font-medium tabular-nums',
          active ? 'bg-primary/15 text-primary-text' : 'bg-muted text-muted-foreground',
        )}
      >
        {shownCount(unread)}
      </span>
    )}
  </Link>
);

interface SourceLinkProps {
  orgId: string;
  inbox: NotificationSource;
  active: boolean;
  nested: boolean;
  /** A drop ends with a click on the dragged link, which must not open it. */
  wasDragged: () => boolean;
}

const SourceLink = ({ orgId, inbox, active, nested, wasDragged }: SourceLinkProps) => {
  const { hrefOf } = useInboxAddress();

  return (
    <NavLink
      to={hrefOf({ workspace: orgId, source: inbox.source })}
      active={active}
      name={sourceName(inbox)}
      unread={inbox.unread}
      nested={nested}
      onClick={(event) => {
        if (wasDragged()) event.preventDefault();
      }}
    >
      <SourceIcon inbox={inbox} className="size-4 shrink-0 text-muted-foreground" />
    </NavLink>
  );
};

/**
 * A plugin's inbox. The drag moves a wrapper with only the pointer listeners, so the link stays
 * the one control (no button around it) and keeps its keys.
 */
const SortableSourceLink = (props: SourceLinkProps) => {
  const { isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: props.inbox.source,
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn('sortable rounded-md', isDragging && 'relative z-10 bg-accent shadow-sm')}
      style={{
        '--sortable-transform': CSS.Transform.toString(transform),
        '--sortable-transition': transition,
      }}
    >
      <SourceLink {...props} />
    </div>
  );
};

/** A workspace's inboxes, erxes' own first; drag a plugin's to reorder them. */
const Sources = ({
  orgId,
  source,
  nested,
}: {
  orgId: string;
  source?: string;
  nested: boolean;
}) => {
  const sources = useInboxSources(orgId);
  const order = useInboxOrder();
  const sensors = usePointerSortSensors();
  const dragging = useRef(false);
  const plugins = sources.flatMap((inbox) => (inbox.source === CORE_INBOX ? [] : [inbox.source]));

  const sortList = useSortList(
    (id) => {
      const inbox = sources.find((item) => item.source === id);

      return inbox ? sourceName(inbox) : String(id);
    },
    { pointer: true },
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) order.move(plugins, String(active.id), String(over.id));
  };

  if (!plugins.length) return null;

  return (
    <DndContext
      {...sortList}
      autoScroll={false}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      sensors={sensors}
      onDragStart={() => {
        dragging.current = true;
      }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={plugins} strategy={verticalListSortingStrategy}>
        {/* A drag stays marked until the next press, so the click its drop makes opens nothing. */}
        <div
          className="flex flex-col gap-0.5"
          onPointerDownCapture={() => {
            dragging.current = false;
          }}
        >
          {sources.map((inbox) => {
            const Line = inbox.source === CORE_INBOX ? SourceLink : SortableSourceLink;

            return (
              <Line
                key={inbox.source}
                orgId={orgId}
                inbox={inbox}
                active={source === inbox.source}
                nested={nested}
                wasDragged={() => dragging.current}
              />
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
};

/**
 * Beside the page's list: everything, then the person's workspaces, with the inboxes of the one
 * picked under it. With one workspace, its inboxes alone.
 */
export const InboxNav = ({
  workspaces,
  picked,
  source,
  total,
}: {
  workspaces: InboxWorkspace[];
  picked?: InboxWorkspace;
  source?: string;
  /** Unread everywhere, invitations too. */
  total: number;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'notifications' });
  const { hrefOf } = useInboxAddress();
  const [only] = workspaces.length === 1 ? workspaces : [];

  return (
    <nav
      className="styled-scroll hidden w-60 shrink-0 flex-col gap-0.5 overflow-y-auto border-r bg-sidebar p-2 md:flex"
      aria-label={t('inboxes', 'Inboxes')}
    >
      <NavLink
        to={hrefOf({ workspace: only?.orgId })}
        active={only ? !source : !picked}
        name={t('all', 'All')}
        unread={total}
      >
        <IconInbox className="size-4 shrink-0 text-muted-foreground" />
      </NavLink>
      {only ? (
        <Sources orgId={only.orgId} source={source} nested={false} />
      ) : (
        workspaces.map(({ orgId, name, logoUrl, unread }) => (
          <div key={orgId} className="flex flex-col gap-0.5">
            <NavLink
              to={hrefOf({ workspace: orgId })}
              active={picked?.orgId === orgId && !source}
              name={name}
              unread={unread}
            >
              <WorkspaceBadge name={name} logoUrl={logoUrl} orgId={orgId} size="sm" />
            </NavLink>
            {picked?.orgId === orgId && <Sources orgId={orgId} source={source} nested />}
          </div>
        ))
      )}
    </nav>
  );
};
