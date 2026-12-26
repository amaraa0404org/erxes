import { pluginLink } from '@erxes/plugin-sdk/link';
import { createORPCClient } from '@orpc/client';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import type { Client } from '@__id__/api';
import { pluginFetch } from 'erxes-ui';

/** The plugin's name in core. */
export const PLUGIN = '__id__';

/** `pluginFetch` adds the API's address and this member's 5-minute session token. */
const link = pluginLink((path, init) => pluginFetch(PLUGIN, path, init));

/** The API, typed from api/src/router.ts: `await client.items.list({})`. */
const client: Client = createORPCClient(link);

/**
 * TanStack Query options per procedure: `useQuery(orpc.items.list.queryOptions({ input }))`.
 * Keys start with the plugin name: plugins share web's query cache, so another plugin's `me`
 * or `list` never answers this one's.
 */
export const orpc = createTanstackQueryUtils(client, { path: [PLUGIN] });
