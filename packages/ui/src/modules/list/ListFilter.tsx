import { useAutoAnimate } from '@formkit/auto-animate/react';
import { IconFilterOff } from '@tabler/icons-react';
import { type ElementType, type ReactNode } from 'react';
import { lazyNamed, LoadingBoundary } from 'erxes-ui/utils/lazy-named';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/button';
import { Empty } from '../../components/empty';
import { useHostSession, useWorkspaceToday } from '../../utils/session';
import type { TConditionGroup, TConditionLookups } from '../conditions/conditions';
import { sentFilter } from '../conditions/periods';
import { useBranchHost, useFollowedBranch } from './branch';
import { useListConditions } from './filter/listFilterQuery';
import { type TCheckedListType, useListViews } from './ViewBar';

/**
 * The bar, fetched the first time a list renders one: erxes-ui is one shared chunk every route
 * loads, and the bar with its condition editor is too much of it for pages without a list.
 */
const ListFilterBar = lazyNamed(() => import('./filter/ListFilterBar'), 'ListFilterBar');

/**
 * A field a list can filter by, for `ListFilter`'s `fields`.
 * Its menu, chips and the advanced filter show it.
 */
export type TListFilterField = {
  /** The rules' `path` in the filter the list's API gets: `subject.<column>`, e.g. `subject.stageId`. */
  path: string;
  label: string;
  /**
   * How it compares: contains (text), ranges (number), relative dates, yes/no, a pick from
   * `options`, a team member (from `members`), a tag (from `tags`), a customer or company
   * (searched in `contacts`), a product (searched in `products`). The rule's value is the picked ids.
   */
  type:
    | 'text'
    | 'number'
    | 'date'
    | 'boolean'
    | 'select'
    | 'member'
    | 'tags'
    | 'customer'
    | 'company'
    | 'product';
  /** A `select`'s choices. */
  options?: { value: string; label: string }[];
  /** Instead of the type's icon. */
  icon?: ElementType;
  /** The menu's heading it lists under; `fields` by default. `plugin`: under `groupLabel`. */
  group?: 'fields' | 'lead' | 'company' | 'activity' | 'custom' | 'plugin';
  /** The heading instead of the group's own: a plugin's title, for the fields it keeps. */
  groupLabel?: string;
  /** A `number` that is money: stored in this currency's smallest unit, typed in its major one. */
  currency?: string;
  /**
   * A measure of related records (`Deals: count`, `Deals: Amount (total)`): the advanced filter
   * keeps a rule on it to the records matching a "where" on `fields` ("only deals where Stage is
   * Won"). The rule sends it as its `where`, on the fields' paths.
   */
  relation?: { label: string; fields: TListFilterField[] };
};

/** The props of `ListFilter`: its `id`, `fields`, lookups and record count. */
export type TListFilterProps<T extends string = string> = TConditionLookups & {
  /** Unique per list, e.g. `sales-deals`: its menu's hotkey scope. */
  id: string;
  fields: TListFilterField[];
  /** How many records match, shown after the chips; undefined while it loads. */
  totalCount?: number | null;
  /** The count stopped at its cap ("1,000+"). */
  totalCapped?: boolean;
  /** The list's own controls, before the menu: `DisplayMenu`, an Archived toggle. */
  children?: ReactNode;
  /** While `fields` load, and why they didn't; the menu says so. */
  loading?: boolean;
  error?: Error | null;
  /** Beside the chips, before the count: what a saved view changed. */
  status?: ReactNode;
  /**
   * The list's record type, `<plugin>:<record>`, as its `ViewBar` has it: while the list differs
   * from its saved view, the bar offers to reset it or save it as a view.
   */
  recordType?: TCheckedListType<T>;
};

/**
 * A list's filter: a view bar button, and a chip row while it filters.
 * The field picker opens on `F` and holds search and the advanced filter, a popover of
 * "Where / And / Or" rows. Each chip is one condition whose field, operator and value open in
 * place. The conditions and search live in the address (shared links and reloads keep them);
 * `useListFilterParams()` reads them for the list's query. `member` fields pick
 * from `members`, `tags` fields from `tags`, `customer` and `company` fields from `contacts`,
 * `product` fields from `products`: in erxes `memberQueries`, `contactSearchQueries` and
 * `productSearchQueries` from `@erxes/core-contract/client` and the
 * tags query of the record type; outside erxes, the plugin's own.
 */
export const ListFilter = <const T extends string = string>({
  recordType,
  ...props
}: TListFilterProps<T>) => {
  const [barRef] = useAutoAnimate({ duration: 150 });
  const host = useListViews();
  const status = props.status ?? (recordType && host && <host.Changes recordType={recordType} />);

  return (
    <div ref={barRef} className="flex min-w-0 flex-1 items-center justify-end gap-1">
      <LoadingBoundary>
        <ListFilterBar {...props} status={status} />
      </LoadingBoundary>
    </div>
  );
};

/** The paths a filter's rules are on, in its groups too. */
const pathsOf = ({ rules }: TConditionGroup): string[] =>
  rules.flatMap((rule) => ('match' in rule ? pathsOf(rule) : rule.path));

/** The filter kept to some branches, on the list's path for them. */
const inBranches = (
  filter: TConditionGroup | null,
  path: string,
  branchIds: string[],
): TConditionGroup => ({
  match: 'all',
  rules: [
    { path, op: 'in', value: branchIds },
    ...(filter?.match === 'any' ? [filter] : (filter?.rules ?? [])),
  ],
});

/**
 * `ListFilter`'s conditions and search, as params for the list's query.
 * `filter` is core's condition group (`ConditionGroup` from `@erxes/core-contract`) as JSON,
 * its rules on the fields' paths, and `search` the search. Both are undefined when unset.
 * Periods leave as their first and last day, each with the workspace's time zone.
 * `branch` is the path of a list's branch, when its records have one: the list then follows the
 * branch picked in erxes's top bar, unless its own filter has a rule on that path.
 */
export const useListFilterParams = ({ branch }: { branch?: string } = {}) => {
  const { advanced, search } = useListConditions();
  const today = useWorkspaceToday();
  const zone = useHostSession()?.organization.timezone;
  const ruled = branch !== undefined && advanced !== null && pathsOf(advanced).includes(branch);
  const branchIds = useFollowedBranch(branch !== undefined, !ruled);
  const own = advanced && sentFilter(advanced, { today, zone });
  const filter = branch && branchIds ? inBranches(own, branch, branchIds) : own;

  return { filter: filter ? JSON.stringify(filter) : undefined, search: search || undefined };
};

/**
 * A list's empty state while `ListFilter` filters it, with Clear filters.
 * "No customers match these filters" and a button that clears them; one that shows all branches
 * while the list keeps to the top bar's; `fallback`, the list's own empty state, when neither.
 * `records` names them ("customers"); "records" by default.
 */
export const ListFilterEmpty = ({
  records,
  fallback = null,
}: {
  records?: string;
  fallback?: ReactNode;
}) => {
  const { t } = useTranslation('views', { keyPrefix: 'filter' });
  const { active, clear } = useListConditions();
  const branch = useBranchHost();

  if (!active && !branch?.narrows) return fallback;

  return (
    <Empty className="pointer-events-none absolute inset-x-0 top-2/5">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconFilterOff />
        </Empty.Media>
        <Empty.Title>
          {active
            ? t('no-records', {
                records: records ?? t('records', 'records'),
                defaultValue: 'No {{records}} match these filters',
              })
            : t('no-records-branch', {
                records: records ?? t('records', 'records'),
                defaultValue: 'No {{records}} in this branch',
              })}
        </Empty.Title>
        {active && (
          <Empty.Description>
            {t('no-records-hint', 'Change a condition or clear them to see every record.')}
          </Empty.Description>
        )}
      </Empty.Header>
      <Empty.Content className="pointer-events-auto flex-row justify-center">
        {active && (
          <Button variant="outline" onClick={clear}>
            {t('clear-filters', 'Clear filters')}
          </Button>
        )}
        {branch?.narrows && (
          <Button variant="outline" onClick={branch.showAll}>
            {t('show-all-branches', 'Show all branches')}
          </Button>
        )}
      </Empty.Content>
    </Empty>
  );
};
