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
import { cn, ContextMenu, TabButton, useSortList, useSortRoleDescription } from 'erxes-ui';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { usePointerSortSensors } from '~/lib/sortSensors';
import { WorkspaceMark } from '~/modules/workspaces/crossWorkspaceScope';
import type { AppTab } from './useAppTabs';
import {
  focusTabByKey,
  handleTabKey,
  middleClickToClose,
  TabCloseButton,
  TabIcon,
  TabMenu,
  type TabMenuActions,
} from './CoreTabAppTabParts';
import { CoreTabTooltip } from './CoreTabTooltip';
import { useCoreTabVertical } from './coreTabSide';

/**
 * A tab's text. Another workspace's tab shows its mark and short label, and reads its full
 * `label` ("Settings in Tuul"), so what is seen stays part of what is read.
 */
const TabLabel = ({ app, label }: { app: AppTab; label: string }) =>
  app.workspace ? (
    <>
      <WorkspaceMark name={app.workspace.name} />
      <span aria-hidden className="min-w-0 flex-1 truncate">
        {app.label}
      </span>
      <span className="sr-only">{label}</span>
    </>
  ) : (
    <span className="min-w-0 flex-1 truncate">{app.label}</span>
  );

const CoreTabAppTab = ({
  app,
  active,
  tabbable,
  onSelect,
  onClose,
  onKeyDown,
  ...menu
}: TabMenuActions & {
  app: AppTab;
  active: boolean;
  /** The one tab Tab stops on: the active one, else the first (Settings has no app tab). */
  tabbable: boolean;
  onSelect: () => void;
  onClose: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { t: tw } = useTranslation('crossWorkspace');
  const vertical = useCoreTabVertical();

  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: app.id,
    attributes: { roleDescription: useSortRoleDescription() },
  });

  const ref = useRef<HTMLDivElement | null>(null);

  // Another organisation's tab says where it opens.
  const label = app.workspace
    ? tw('tab-in', '{{page}} in {{name}}', { page: app.label, name: app.workspace.name })
    : app.label;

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
          render={
            // A rail has room for the icon only: a square pill, its label in a tooltip.
            <TabButton
              render={<div />}
              variant={vertical ? 'pill' : 'raised'}
              active={active}
              dragging={isDragging}
              className={cn('group/tab', vertical ? 'size-8 justify-center' : 'min-w-24 max-w-48')}
            />
          }
          onClick={onSelect}
          onKeyDown={(event) => handleTabKey(event, { onSelect, onClose, onKeyDown })}
        >
          <TabIcon icon={app.icon} active={active} dragging={isDragging} />
          {!vertical && (
            <>
              <TabLabel app={app} label={label} />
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

/** Browser-like app tabs: click to switch, × or middle click to close, drag to reorder. */
export const CoreTabAppTabs = ({
  tabs,
  activeId,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseToRight,
  onMove,
}: {
  tabs: AppTab[];
  activeId?: string;
  onSelect: (app: AppTab) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToRight: (id: string) => void;
  onMove: (fromId: string, toId: string) => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const listRef = useRef<HTMLDivElement | null>(null);
  const vertical = useCoreTabVertical();

  const sensors = usePointerSortSensors();

  const sortList = useSortList((id) => tabs.find((tab) => tab.id === id)?.label ?? String(id), {
    pointer: true,
  });

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
  };

  const tabbableId = tabs.some((tab) => tab.id === activeId) ? activeId : tabs[0]?.id;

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
      <div
        ref={listRef}
        role="tablist"
        aria-label={t('plugins', 'Apps')}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        className={cn(
          'hide-scroll flex flex-1 items-center gap-1',
          vertical ? 'min-h-0 flex-col overflow-y-auto' : 'min-w-0 overflow-x-auto',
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
              onSelect={() => onSelect(app)}
              onClose={() => onClose(app.id)}
              onCloseOthers={() => onCloseOthers(app.id)}
              onCloseToRight={() => onCloseToRight(app.id)}
              onKeyDown={(event) =>
                focusTabByKey(listRef, event, { index, count: tabs.length, vertical })
              }
            />
          ))}
        </SortableContext>
      </div>
    </DndContext>
  );
};
