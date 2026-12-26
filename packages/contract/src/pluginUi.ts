import { z } from 'zod';
import { httpUrl } from './common';

/** A Tabler icon's name: `notes`. */
export const IconName = z.string().regex(/^[a-z][a-z0-9-]{0,59}$/, 'a-z, 0-9 and -');

const Path = z
  .string()
  .trim()
  .max(200)
  .regex(/^\/?[a-z0-9]/i, 'a path like /sales/settings');

/**
 * What erxes draws of a plugin before its code is there, as its `CONFIG` says it. Its code then
 * loads when somebody opens the plugin or a record of its. A plugin that hides itself from some
 * people (`checkAccess`) leaves this out, because only its code knows whom from; erxes then loads
 * its `./config` after the first page.
 */
export const PluginOutline = z.object({
  icon: IconName,
  /** Its apps, as `CONFIG.modules`; none: no page of its own. */
  apps: z
    .array(z.object({ name: z.string().trim().min(1).max(60), path: Path, icon: IconName }))
    .max(20),
  /**
   * Its first settings page (`CONFIG.settings`), else the fields of its first record type with
   * `dataFields`: `/settings/data-model/fields/<type>`.
   */
  settings: Path.optional(),
  /** The permission each of its reports asks for (`CONFIG.reports`); null: open to everybody. */
  reports: z.array(z.string().max(100).nullable()).max(50).optional(),
  /** It has something on every page (`CONFIG.floatingWidget`): its code loads after the page. */
  everyPage: z.boolean().optional(),
});

export type PluginOutline = z.infer<typeof PluginOutline>;

/** Module Federation remote: container name and `remoteEntry.js` address. */
export const PluginUi = z.object({
  remote: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,59}$/),
  entry: httpUrl(500),
  outline: PluginOutline.optional(),
});
