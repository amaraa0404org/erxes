import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import {
  restrictToHorizontalAxis,
  restrictToParentElement,
  restrictToVerticalAxis,
} from '@dnd-kit/modifiers';
import {
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn, ContextMenu, useSortList, useSortRoleDescription } from 'erxes-ui';
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { usePointerSortSensors } from '~/lib/sortSensors';
import type { NavApp } from './apps';
import {
  focusTabByKey,
  handleTabKey,
  middleClickToClose,
  TabCloseButton,
  TabIcon,
  TabMenu,
  TabSurface,
  type TabMenuActions,
} from './CoreTabAppTabParts';
import { CoreTabTooltip } from './CoreTabTooltip';
import { useCoreTabVertical } from './coreTabSide';

const CoreTabAppTab = ({
  app,
  active,
  tabbable,
  onPoint,
  onSelect,
  onClose,
  onKeyDown,
  ...menu
}: TabMenuActions & {
  app: NavApp;
  active: boolean;
  /** The one tab Tab stops on: the active one, else the first (Settings has no app tab). */
  tabbable: boolean;
  onPoint: () => void;
  onSelect: () => void;
  onClose: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const vertical = useCoreTabVertical();

  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: app.id,
    attributes: { roleDescription: useSortRoleDescription() },
  });

  const ref = useRef<HTMLDivElement | null>(null);

  const { label } = app;
  const closeLabel = t('close-tab', { page: label, defaultValue: `Close ${label}` });

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  // The drag moves this wrapper, so the tab keeps its own colour transitions.
  const tab = (
    <div
      ref={setNodeRef}
      className={cn('sortable shrink-0', isDragging && 'z-10')}
      style={{
        '--sortable-transform': CSS.Transform.toString(transform),
        '--sortable-transition': transition,
      }}
    >
      <ContextMenu>
        <ContextMenu.Trigger
          {...attributes}
          {...listeners}
          {...middleClickToClose(listeners, onClose)}
          ref={ref}
          role="tab"
          aria-selected={active}
          tabIndex={tabbable ? 0 : -1}
          title={vertical ? undefined : label}
          aria-label={vertical ? label : undefined}
          data-active={active}
          render={<TabSurface active={active} dragging={isDragging} />}
          onPointerEnter={onPoint}
          onClick={onSelect}
          onKeyDown={(event) => handleTabKey(event, { onSelect, onClose, onKeyDown })}
        >
          <TabIcon icon={app.icon} active={active} dragging={isDragging} />
          {!vertical && (
            <>
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <TabCloseButton label={closeLabel} active={active} onClose={onClose} />
            </>
          )}
        </ContextMenu.Trigger>
        <TabMenu closeLabel={closeLabel} onClose={onClose} {...menu} />
      </ContextMenu>
    </div>
  );

  return vertical ? <CoreTabTooltip label={label}>{tab}</CoreTabTooltip> : tab;
};

/** Dragging a tab along the list, by pointer or keyboard, reports the move. */
const TabSorting = ({
  tabs,
  vertical,
  onMove,
  children,
}: {
  tabs: NavApp[];
  vertical: boolean;
  onMove: (fromId: string, toId: string) => void;
  children: ReactNode;
}) => {
  const sensors = usePointerSortSensors();

  const sortList = useSortList((id) => tabs.find((tab) => tab.id === id)?.label ?? String(id), {
    pointer: true,
  });

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
  };

  return (
    <DndContext
      {...sortList}
      autoScroll={false}
      collisionDetection={closestCenter}
      modifiers={[
        vertical ? restrictToVerticalAxis : restrictToHorizontalAxis,
        restrictToParentElement,
      ]}
      sensors={sensors}
      onDragEnd={handleDragEnd}
    >
      {children}
    </DndContext>
  );
};

/** Browser-like app tabs: click to switch, × or middle click to close, drag to reorder. */
export const CoreTabAppTabs = ({
  tabs,
  activeId,
  onPoint,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseToRight,
  onMove,
  extraTab,
}: {
  tabs: NavApp[];
  activeId?: string;
  /** A tab after the apps', open now, so it is the one Tab stops on. */
  extraTab?: ReactNode;
  /** The pointer reached the tab of the app at `path`. */
  onPoint: (path: string) => void;
  onSelect: (app: NavApp) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToRight: (id: string) => void;
  onMove: (fromId: string, toId: string) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const listRef = useRef<HTMLDivElement | null>(null);
  const vertical = useCoreTabVertical();

  const firstId = extraTab ? undefined : tabs[0]?.id;
  const tabbableId = tabs.some((tab) => tab.id === activeId) ? activeId : firstId;
  const count = tabs.length + (extraTab ? 1 : 0);

  return (
    <TabSorting tabs={tabs} vertical={vertical} onMove={onMove}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={t('plugins', 'Apps')}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        className={cn(
          'hide-scroll flex-1 items-center gap-1',
          vertical
            ? 'flex min-h-0 flex-col overflow-y-auto'
            : 'hidden min-w-0 overflow-x-auto sm:flex',
        )}
      >
        <SortableContext
          items={tabs.map((tab) => tab.id)}
          strategy={vertical ? verticalListSortingStrategy : horizontalListSortingStrategy}
        >
          {tabs.map((app, index) => (
            <CoreTabAppTab
              key={app.id}
              app={app}
              active={app.id === activeId}
              tabbable={app.id === tabbableId}
              canCloseOthers={tabs.length > 1}
              canCloseToRight={index < tabs.length - 1}
              onPoint={() => onPoint(app.path)}
              onSelect={() => onSelect(app)}
              onClose={() => onClose(app.id)}
              onCloseOthers={() => onCloseOthers(app.id)}
              onCloseToRight={() => onCloseToRight(app.id)}
              onKeyDown={(event) => focusTabByKey(listRef, event, { index, count, vertical })}
            />
          ))}
        </SortableContext>
        {extraTab}
      </div>
    </TabSorting>
  );
};
