import { parseAsJson, parseAsString, useQueryStates } from 'nuqs';
import { todayIn } from '../../../lib/format';
import { useWorkspaceToday } from '../../../utils/session';
import { ConditionGroup, type TConditionGroup } from '../../conditions/conditions';
import { onDay } from '../../conditions/periods';

/** A filter from outside, its periods on the days they are now; null when it isn't one. */
const parseFilter = (value: unknown) => {
  const group = ConditionGroup.safeParse(value).data;

  return group ? onDay(group, todayIn()) : null;
};

/**
 * The URL params holding a list's filter, as nuqs parsers.
 * Shared links and reloads keep the filter: `advanced` is the condition group as JSON, and
 * `searchValue` the search. A period ("this month") reads as its days now, whenever the link or
 * saved view was made.
 */
export const listFilterQuery = {
  // Anyone can edit a URL: a filter that doesn't parse reads as none.
  advanced: parseAsJson(parseFilter),
  searchValue: parseAsString,
};

/** The list's conditions (null without any) and search, and how the bar changes them. */
export const useListConditions = () => {
  const today = useWorkspaceToday();

  const [{ advanced, searchValue }, setQueries] = useQueryStates(listFilterQuery, {
    history: 'replace',
  });

  // The parser knows only the browser's day; periods go by the workspace's.
  const filter = advanced?.rules.length ? onDay(advanced, today) : null;

  return {
    advanced: filter,
    search: searchValue,
    /** Whether the list is filtered or searched. */
    active: filter !== null || Boolean(searchValue),
    setAdvanced: (next: TConditionGroup | null) =>
      void setQueries({ advanced: next?.rules.length ? next : null }),
    setSearch: (next: string | null) => void setQueries({ searchValue: next || null }),
    clear: () => void setQueries({ advanced: null, searchValue: null }),
  };
};
