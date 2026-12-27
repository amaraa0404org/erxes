import { IconBuilding, IconChevronDown } from '@tabler/icons-react';
import { cn, DropdownMenu, lazyNamed, LoadingBoundary, Spinner } from 'erxes-ui';
import { useAtom } from 'jotai';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCoreTabSide, useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { BarButton } from '~/modules/navigation/CoreTabControls';
import { CoreTabTooltip } from '~/modules/navigation/CoreTabTooltip';
import { useUnread } from '~/modules/notifications/useInbox';
import { lastOwnerState } from './delete/lastOwner';
import { useWorkspaces } from './workspaces';

// Loaded when a menu first opens: the top bar is in every page's shell.
const WorkspaceSelector = lazyNamed(() => import('./WorkspaceSelector'), 'WorkspaceSelector');
const AddWorkspaceDialog = lazyNamed(() => import('./AddWorkspaceDialog'), 'AddWorkspaceDialog');
const LastOwner = lazyNamed(() => import('./delete/LastOwner'), 'LastOwner');

/** Something is unread in a workspace this page isn't in. */
const UnreadDot = () => (
  <span
    aria-hidden
    className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-sidebar bg-destructive group-data-[framed=true]/layout:border-transparent"
  />
);

/** What the button shows: the picture, then the name; down the side of a frame, the picture alone. */
const Face = ({ name, badge, dotted }: { name: string; badge?: ReactNode; dotted: boolean }) => {
  const vertical = useCoreTabVertical();
  const picture = badge ?? (vertical && <IconBuilding className="size-4" />);
  const dot = dotted && <UnreadDot />;

  return (
    <>
      {picture && (
        <span className="relative flex">
          {picture}
          {dot}
        </span>
      )}
      {!vertical && (
        <>
          <span
            className={cn(
              'max-w-36 truncate font-semibold md:max-w-52',
              badge && 'hidden sm:inline',
            )}
          >
            {name}
          </span>
          <span
            className={cn('relative flex text-muted-foreground', badge && 'max-[390px]:hidden')}
          >
            <IconChevronDown className="size-3.5" />
            {!picture && dot}
          </span>
        </>
      )}
    </>
  );
};

/**
 * The bar's first button, where the page is: a workspace, or the person's account. Its menu
 * starts with the person's workspaces, when they have an account, then holds `children`.
 */
export const BarMenu = ({
  name,
  badge,
  children,
}: {
  name: string;
  /** Its picture; on a narrow screen it stands for the name. */
  badge?: ReactNode;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('workspace', { keyPrefix: 'workspaces' });
  const workspaces = useWorkspaces();
  const { byOrg } = useUnread();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useAtom(lastOwnerState);
  const vertical = useCoreTabVertical();
  const side = useCoreTabSide();

  const elsewhere = (workspaces?.personal ? Object.entries(byOrg) : []).reduce(
    (sum, [orgId, count]) => (orgId === workspaces?.current?.orgId ? sum : sum + count),
    0,
  );

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <CoreTabTooltip label={name}>
          <DropdownMenu.Trigger
            render={
              <BarButton
                named={!vertical}
                aria-label={
                  elsewhere ? t('menu-unread', { name, count: elsewhere }) : t('menu', { name })
                }
              />
            }
          >
            <Face name={name} badge={badge} dotted={elsewhere > 0} />
          </DropdownMenu.Trigger>
        </CoreTabTooltip>
        <DropdownMenu.Content
          align="start"
          side={side}
          sideOffset={8}
          className="max-h-(--available-height) w-64 min-w-64! overflow-y-auto"
        >
          <LoadingBoundary fallback={<Spinner size="sm" className="mx-auto my-6" />}>
            {open && workspaces?.personal && (
              <WorkspaceSelector state={workspaces} unread={byOrg} onAdd={() => setAdding(true)} />
            )}
            {workspaces?.personal && children && <DropdownMenu.Separator />}
            {open && children}
          </LoadingBoundary>
        </DropdownMenu.Content>
      </DropdownMenu>
      <LoadingBoundary fallback={null}>
        {adding && <AddWorkspaceDialog open onOpenChange={setAdding} />}
        {leaving && <LastOwner leaving={leaving} onClose={() => setLeaving(null)} />}
      </LoadingBoundary>
    </>
  );
};
