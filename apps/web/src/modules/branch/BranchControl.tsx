import { IconBuildingStore, IconChevronDown, IconChevronRight, IconX } from '@tabler/icons-react';
import { cn, Popover, Sheet, Spinner } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyNamed } from '~/lib/lazyNamed';
import { BarButton } from '~/modules/navigation/CoreTabControls';
import { useBranchChoice } from './branchChoice';
import { followersState, useHasBranches, usePickedBranch } from './BranchHost';

const BranchOptions = lazyNamed(() => import('./BranchOptions'), 'BranchOptions');

/** In the bar; on a line over the page; or on that line on a phone, opening from the bottom. */
type Place = 'bar' | 'line' | 'phone';

/**
 * The branch: on screens that follow it, "All branches" until one is picked, and in the bar of
 * the others the picked one, dimmed. Nothing in a workspace without branches.
 */
export const BranchControl = ({ place }: { place: Place }) => {
  const { t } = useTranslation('branch');
  const { choose } = useBranchChoice();
  const followers = useAtomValue(followersState);
  const branch = usePickedBranch();
  const followed = followers.length > 0;
  const offered = useHasBranches(followed);
  const [open, setOpen] = useState(false);

  if (place === 'bar' ? !branch && !offered : !offered) return null;

  // The list's own filter has a branch, which wins over the bar's.
  const idle = !followers.some(({ narrows }) => narrows);
  const name = branch ? (branch.name ?? t('branch')) : t('all');

  const face = (
    <>
      <IconBuildingStore className="size-4 text-muted-foreground" />
      <span
        className={cn('max-w-52 min-w-0 truncate', idle && 'font-normal text-muted-foreground')}
      >
        {name}
      </span>
      <IconChevronDown className="size-3.5 text-muted-foreground" />
    </>
  );

  const button = <BarButton named className="min-w-0 shrink" aria-label={t('open', { name })} />;

  const options = (
    <Suspense fallback={<Spinner size="sm" className="mx-auto my-6" />}>
      <BranchOptions onPicked={() => setOpen(false)} />
    </Suspense>
  );

  const control = (
    <div className="flex min-w-0 items-center">
      {place === 'bar' && (
        <IconChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      {place === 'phone' ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <Sheet.Trigger render={button}>{face}</Sheet.Trigger>
          <Sheet.View side="bottom">
            <Sheet.Header>
              <Sheet.Title>{t('branch')}</Sheet.Title>
              <Sheet.Close />
            </Sheet.Header>
            <Sheet.Content inset="none" className="max-h-144">
              {options}
            </Sheet.Content>
          </Sheet.View>
        </Sheet>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <Popover.Trigger render={button}>{face}</Popover.Trigger>
          <Popover.Content
            align="start"
            sideOffset={8}
            variant="flush"
            aria-label={t('branch')}
            className="w-auto"
          >
            {options}
          </Popover.Content>
        </Popover>
      )}
      {branch && (
        <BarButton
          className="w-7 min-w-7 text-muted-foreground"
          aria-label={t('show-all')}
          title={t('show-all')}
          onClick={() => choose(null)}
        >
          <IconX className="size-3.5" />
        </BarButton>
      )}
    </div>
  );

  return place === 'bar' ? (
    control
  ) : (
    <div className="flex h-9 shrink-0 items-center border-b bg-background px-2.5 print:hidden">
      {control}
    </div>
  );
};
