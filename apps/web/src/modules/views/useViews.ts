import type { FilterField, View, ViewListType, ViewRecordType } from '@erxes/core-contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { isApiError, messageOf, orpc } from '@erxes/core-contract/client';
import { useCan, useSession } from '~/modules/auth/session';
import { isPluginList, listQuery } from './viewLinks';

/** Amounts stored in the currency's smallest unit, shown and typed in the organisation's currency. */
const MONEY_PATHS: Partial<Record<ViewRecordType, string[]>> = { product: ['subject.price'] };

/** What sharing a core list's view with the team takes. */
const SHARE_PERMISSIONS = {
  customer: 'contacts.edit',
  lead: 'contacts.edit',
  company: 'contacts.edit',
  company_lead: 'contacts.edit',
  product: 'products.manage',
  ebarimt_receipt: 'ebarimt.view',
} as const satisfies Record<ViewRecordType, string>;

/** Whose tags a list's filter picks from; none for lists without tags. */
export const subjectOf = (recordType: ViewRecordType) =>
  recordType === 'product' || recordType === 'ebarimt_receipt'
    ? null
    : recordType === 'company' || recordType === 'company_lead'
      ? 'company'
      : 'customer';

/** Sharing a view with the team needs the list's edit permission. */
export const useCanShareViews = (recordType: ViewListType) => {
  const can = useCan();

  // Any member may share a plugin's list: its API decides what the list shows.
  if (isPluginList(recordType)) return true;

  return can(SHARE_PERMISSIONS[recordType]);
};

/** The advanced filter, the selected view and the search, all kept in the address (shareable, survive reloads). */
export const useListQuery = () => {
  const [{ advanced, view, searchValue }, setQueries] = useQueryStates(listQuery, {
    history: 'replace',
  });

  return {
    advanced: advanced?.rules.length ? advanced : null,
    viewId: view,
    search: searchValue,
    /** Opens a view: its filter and search replace the current ones. */
    openView: (target: View | null) =>
      void setQueries({
        view: target?.id ?? null,
        advanced: target?.filter?.rules.length ? target.filter : null,
        searchValue: target?.search ?? null,
      }),
  };
};

/** The saved views of every list: the page starts with them (`beginWithStart`). */
const viewsQuery = orpc.views.list.queryOptions({ input: {} });

export const useViews = (recordType: ViewListType) =>
  useQuery({
    ...viewsQuery,
    select: ({ data }) => data.filter((view) => view.recordType === recordType),
  });

/**
 * A contact's own fields in the member's language, by their path in a filter; the API names them
 * in English. The activity's words are the same fields; `contact-fields` has the ones it lacks.
 */
const useContactFieldLabel = () => {
  const { t } = useTranslation('views');

  return ({ path, label }: Pick<FilterField, 'path' | 'label'>) => {
    const key = path.replace('subject.', '');

    return t([`contact-fields.${key}`, `common:activity.fields.${key}`], label);
  };
};

export const useFilterFields = (recordType: ViewRecordType) => {
  const contactLabel = useContactFieldLabel();
  const contacts = subjectOf(recordType) !== null;
  const { currency } = useSession().organization;
  const money = MONEY_PATHS[recordType] ?? [];

  return useQuery(
    orpc.views.fields.queryOptions({
      input: { recordType },
      staleTime: 60_000,
      select: ({ data }): (FilterField & { currency?: string })[] =>
        data.map((field) => ({
          ...field,
          ...(contacts && { label: contactLabel(field) }),
          ...(money.includes(field.path) && { currency }),
        })),
    }),
  );
};

/**
 * Whether the list's filter is the view's. The view's is read as the address's is: a period
 * ("this month") has the days it is now, not those of the day it was saved.
 */
const sameFilter = (saved: View['filter'], shown: View['filter']) => {
  const read = saved?.rules.length ? listQuery.advanced.parse(JSON.stringify(saved)) : null;

  return JSON.stringify(read) === JSON.stringify(shown);
};

/** Whether the list shows something other than the selected view (or anything, without one). */
export const useViewState = (recordType: ViewListType) => {
  const viewsList = useViews(recordType);
  const views = viewsList.data ?? [];
  const query = useListQuery();
  const current = views.find((view) => view.id === query.viewId) ?? null;
  const filtered = query.advanced !== null || Boolean(query.search);

  const changed = current
    ? !sameFilter(current.filter, query.advanced) ||
      (current.search ?? null) !== (query.search || null)
    : filtered;

  return {
    views,
    error: viewsList.error,
    retry: () => void viewsList.refetch(),
    retrying: viewsList.isFetching,
    current,
    changed,
    filtered,
    query,
  };
};

export const useViewMutations = () => {
  const client = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation('views');
  const { queryKey } = viewsQuery;

  // The sidebar changes at once; the refetch confirms it.
  const patch = (change: (list: View[]) => View[]) => {
    client.setQueryData(queryKey, (old) => (old ? { ...old, data: change(old.data) } : old));
    void client.invalidateQueries({ queryKey });
  };

  const reason = (error: Error) => {
    if (!isApiError(error, 'VIEW_LIMIT')) return messageOf(error);

    const { shared, max } = error.data;

    return shared ? t('shared-limit', { max }) : t('own-limit', { max });
  };

  const onError = (error: Error) =>
    toast({ variant: 'destructive', title: t('save-failed'), description: reason(error) });

  return {
    create: useMutation(
      orpc.views.create.mutationOptions({
        onSuccess: (view) => patch((list) => [...list, view]),
        onError,
      }),
    ),
    update: useMutation(
      orpc.views.update.mutationOptions({
        onSuccess: (view) =>
          patch((list) => list.map((item) => (item.id === view.id ? view : item))),
        onError,
      }),
    ),
    remove: useMutation(
      orpc.views.remove.mutationOptions({
        onSuccess: (_result, { id }) => patch((list) => list.filter((item) => item.id !== id)),
        onError,
      }),
    ),
  };
};
