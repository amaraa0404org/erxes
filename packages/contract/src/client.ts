import { createORPCClient, ORPCError } from '@orpc/client';
import type { ContractRouterClient, ORPCErrorFromErrorMap } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import { createTanstackQueryUtils, type RouterUtils } from '@orpc/tanstack-query';
import DataLoader from 'dataloader';
import type { ERRORS, ErrorCode } from './errors';
import type { coreContract } from './coreContract';
import { coreRoutes } from './routes';
import { CORE_API_PREFIX } from './values';
import { FRONT_HEADER, ORG_HEADER, ORG_QUERY, orgOfPath } from './workspacePaths';

export { ORG_HEADER, ORG_QUERY, orgBasePath, orgOfPath } from './workspacePaths';

/**
 * The organisation this page works in, read once from its address. Switching organisation
 * loads a new page, so the value never changes under a running tab, and each tab keeps its own.
 * Null on an unscoped page: calls then use the session's own organisation.
 */
export const workspaceOrgId: string | null = orgOfPath(globalThis.location?.pathname ?? '');

const CORE_ADDRESS = /^\/core\//;

/**
 * A core address the browser opens itself (`<img src>`, a download link, an EventSource), with
 * `erxesOrg` added for `orgId` so it reaches the same organisation as this page's calls. Other
 * addresses and those that already name one pass as they are.
 */
export const scopeCoreAddress = (address: string, orgId: string | null = workspaceOrgId) => {
  if (!orgId || !CORE_ADDRESS.test(address)) return address;

  const hashAt = address.indexOf('#');
  const path = hashAt < 0 ? address : address.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : address.slice(hashAt);
  const queryAt = path.indexOf('?');
  const params = new URLSearchParams(queryAt < 0 ? '' : path.slice(queryAt + 1));

  if (params.has(ORG_QUERY)) return address;

  params.set(ORG_QUERY, orgId);

  return `${queryAt < 0 ? path : path.slice(0, queryAt)}?${params.toString()}${hash}`;
};

/** Whether the person is in this tab now: visible, in the window that has the focus. */
export const isInFront = () =>
  globalThis.document?.visibilityState === 'visible' && globalThis.document.hasFocus();

/** A core client for organisation `orgId`, or the session's own when null. */
const coreClient = (
  orgId: string | null,
  send: typeof globalThis.fetch = (request, init) => globalThis.fetch(request, init),
): ContractRouterClient<typeof coreContract> =>
  createORPCClient(
    new OpenAPILink(coreRoutes, {
      // Always this page's own origin: an organisation id only ever goes into the header.
      url: () => `${window.location.origin}${CORE_API_PREFIX}`,
      fetch: (request, init) => {
        if (orgId) request.headers.set(ORG_HEADER, orgId);

        if (isInFront()) request.headers.set(FRONT_HEADER, '1');

        return send(request, { ...init, credentials: 'same-origin' });
      },
    }),
  );

/**
 * The browser's typed client for /core/v1, from the contract the server implements. web and
 * plugin UIs both import it. They are served from web's origin, so the HttpOnly session cookie
 * goes with every request, and on a page under `/o/<orgId>/` each call names that organisation
 * in `X-Erxes-Org`. Calls return the result or throw an `ORPCError` (`code`, `status`,
 * `data`). It imports no table: the routes come from `routes.json` and the types stay types.
 */
const client: ContractRouterClient<typeof coreContract> = coreClient(workspaceOrgId);

/** `POST /start` that the page's head has sent already: what it answered, or the error it threw. */
export const readStart = (answer: Promise<Response>) =>
  coreClient(null, () => answer).start.page({});

/**
 * `fetch` to an extension's own addresses in core (`/core/v1/x/<extension>`), for its components:
 * signed in as this page's member, in this page's organisation. `orgId` null asks as the signed-in
 * person, in no workspace.
 */
export const extensionFetch =
  (extension: string, orgId: string | null = workspaceOrgId) =>
  (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);

    if (orgId) headers.set(ORG_HEADER, orgId);

    return globalThis.fetch(`${CORE_API_PREFIX}/x/${extension}${path}`, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  };

/** The React Query helpers for core's procedures, as `orpc` and `workspaceOrpc` give them. */
export type CoreQueryUtils = RouterUtils<typeof client>;

/**
 * Every core call: `orpc.users.list.queryOptions({ input })`,
 * `orpc.users.update.mutationOptions()`, or `orpc.files.complete.call(input)`
 * outside React Query. The key is the procedure and its input, so the same
 * request is cached once wherever it's used, in web and in a plugin (they share
 * web's QueryClient), and `invalidateQueries({ queryKey: orpc.users.key() })`
 * reaches every users query. Never write a query key by hand. Its type is named, since the
 * declaration build won't write out one this large.
 */
export const orpc: CoreQueryUtils = createTanstackQueryUtils(client);

/** The first part of every query key `workspaceOrpc` makes: `[WORKSPACE_KEY, orgId, memberId, …]`. */
export const WORKSPACE_KEY = 'workspace';

const workspaceUtils = new Map<string, CoreQueryUtils>();

/**
 * Core calls for another organisation this session works in, as member `memberId` there:
 * `X-Erxes-Org: orgId` on this page's own origin, so core checks the link on every call. Its
 * query keys start with `[WORKSPACE_KEY, orgId, memberId]`, apart from `orpc`'s, so one
 * person's cache in one organisation never answers for another, and
 * `removeQueries({ queryKey: [[WORKSPACE_KEY, orgId]] })` drops all of it when access ends.
 * Pass only an organisation `workspaces.list` returned.
 */
export const workspaceOrpc = (orgId: string, memberId: string): CoreQueryUtils => {
  if (!orgId.trim() || !memberId.trim()) throw new Error('An organisation and member are required');

  const scope = JSON.stringify([orgId, memberId]);
  const known = workspaceUtils.get(scope);

  if (known) return known;

  const utils: CoreQueryUtils = createTanstackQueryUtils(coreClient(orgId), {
    path: [WORKSPACE_KEY, orgId, memberId],
  });

  workspaceUtils.set(scope, utils);

  return utils;
};

/** Member lookups through `api`: `orpc`'s for this page, `workspaceOrpc`'s for another organisation. */
export const memberQueriesOf = (api: CoreQueryUtils) => ({
  team: api.users.list.queryOptions({
    input: { limit: 100, status: 'active' },
    staleTime: 60_000,
  }),
  byIds: (ids: string[]) =>
    api.users.list.queryOptions({
      input: { ids: ids.join(','), limit: 100 },
      staleTime: 5 * 60_000,
    }),
  /** Web's session query (same key), so the pickers' "me first" costs no request. */
  me: api.auth.me.queryOptions({ staleTime: 60_000, retry: false }),
});

/**
 * Where erxes-ui's member pickers and `useMembersById` read members:
 * `<SelectMember.Field members={memberQueries} … />`. The active team is one
 * request and cache entry for every picker and name in web and its plugins.
 */
export const memberQueries = memberQueriesOf(orpc);

/**
 * Reads records by id with one list request for all the ids asked for in the same task, up to
 * 100. An id the list doesn't return (merged into another record, or gone) is read on its own,
 * so it resolves or fails as `get` does. React Query caches the rows, so the loader doesn't.
 */
const loaderById = <Row extends { id: string }>(
  list: (ids: string) => Promise<{ data: Row[] }>,
  get: (id: string) => Promise<Row>,
) =>
  new DataLoader<string, Row>(
    async (ids) => {
      const { data } = await list(ids.join(','));
      const found = new Map(data.map((row) => [row.id, row]));

      // An Error in the list fails that id's lookup only.
      return Promise.all(
        ids.map(async (id) => {
          const row = found.get(id);

          if (row) return row;

          return get(id).catch((error: unknown) =>
            error instanceof Error ? error : new Error(String(error)),
          );
        }),
      );
    },
    { cache: false, maxBatchSize: 100 },
  );

const customerLoader = loaderById(
  (ids) => client.customers.list({ ids, limit: 100 }),
  (id) => client.customers.get({ id }),
);

const companyLoader = loaderById(
  (ids) => client.companies.list({ ids, limit: 100 }),
  (id) => client.companies.get({ id }),
);

/**
 * Where erxes-ui's `ContactLink` reads a customer or company:
 * `<ContactLink contentType="core:customer" contentId={id} contacts={contactQueries} />`.
 * Each is cached under the query web's panel reads, so a name edited there shows in every
 * link, while the links on one page load together in one request.
 */
export const contactQueries = {
  customer: (id: string) => ({
    ...orpc.customers.get.queryOptions({ input: { id }, staleTime: 60_000 }),
    queryFn: () => customerLoader.load(id),
  }),
  company: (id: string) => ({
    ...orpc.companies.get.queryOptions({ input: { id }, staleTime: 60_000 }),
    queryFn: () => companyLoader.load(id),
  }),
};

/**
 * Where erxes-ui's list filter searches customers and companies for `customer` and `company`
 * fields: `<ListFilter contacts={contactSearchQueries} … />`. A rule's picked contacts load by id.
 */
export const contactSearchQueries = {
  customers: ({ search, ids }: { search?: string; ids?: string[] }) =>
    orpc.customers.list.queryOptions({
      input: { limit: ids ? 100 : 20, search, ids: ids?.join(',') },
      staleTime: 60_000,
    }),
  companies: ({ search, ids }: { search?: string; ids?: string[] }) =>
    orpc.companies.list.queryOptions({
      input: { limit: ids ? 100 : 20, search, ids: ids?.join(',') },
      staleTime: 60_000,
    }),
};

/**
 * Where erxes-ui's list filter searches products for `product` fields (a plugin relation's
 * "Product is"): `<ListFilter products={productSearchQueries} … />`. Picked products load by id,
 * archived ones too.
 */
export const productSearchQueries = {
  search: (search: string | undefined) =>
    orpc.products.list.queryOptions({ input: { limit: 20, search, all: true }, staleTime: 60_000 }),
  byIds: (ids: string[]) =>
    orpc.products.lookup.queryOptions({ input: { ids: ids.join(',') }, staleTime: 5 * 60_000 }),
};

/**
 * Where erxes-ui's product pickers read the catalog: `<SelectProduct.InlineCell
 * products={productQueries} … />`. A page of products after `cursor` (archived ones too, as a
 * picker's search lists them), products by id, and every category.
 */
export const productQueries = {
  page: ({
    search,
    categoryId,
    cursor,
  }: {
    search?: string;
    categoryId?: string;
    cursor?: string;
  }) =>
    orpc.products.list.queryOptions({
      input: { limit: 20, search, categoryId, cursor, all: true },
      staleTime: 60_000,
    }),
  byIds: (ids: string[]) => productSearchQueries.byIds(ids),
  categories: orpc.productCategories.list.queryOptions({ staleTime: 60_000 }),
};

/**
 * Where erxes-ui's branch and department pickers read core's units:
 * `<SelectBranches.InlineCell units={unitQueries} … />`. One request per kind, parents first.
 */
export const unitQueries = {
  list: (kind: 'branch' | 'department') =>
    orpc.units.list.queryOptions({ input: { kind }, staleTime: 60_000 }),
};

/** Any error core answers with: one per code in `ERRORS`, with that code's `data`. */
type ApiError = ORPCErrorFromErrorMap<typeof ERRORS>;

/**
 * Whether core answered with `code` (`TAKEN`, `NOT_FOUND`, …). It narrows
 * `error.data` to what `ERRORS` declares for the code, so the field a
 * `TAKEN` is about reads as `error.data.field`.
 */
export const isApiError = <C extends ErrorCode>(
  error: unknown,
  code: C,
): error is Extract<ApiError, { code: C }> =>
  error instanceof ORPCError && error.defined && error.code === code;

/** What to tell the member: the error's message, or the first field the contract refused. */
export const messageOf = (error: unknown) => {
  const issue = isApiError(error, 'INVALID_INPUT') ? error.data.issues[0] : undefined;

  if (issue) return `${issue.path.join('.')}: ${issue.message}`;

  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
};
