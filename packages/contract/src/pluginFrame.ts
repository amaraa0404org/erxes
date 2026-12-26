import { z } from 'zod';
import { httpUrl } from './common';

/**
 * A plugin's screens as pages shown in a closed frame, for one an extension keeps
 * (`Plugin.publisher`): data only, so none of its code runs in erxes. The server's own use `ui`.
 */
export const PluginFrame = z.object({
  url: httpUrl(500),
  pages: z
    .array(
      z.object({
        path: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a-z, 0-9 and -'),
        title: z.string().trim().min(1).max(80),
        /** A Tabler icon's name: `notes`. */
        icon: z.string().regex(/^[a-z][a-z0-9-]{0,59}$/, 'a-z, 0-9 and -'),
      }),
    )
    .min(1)
    .max(10),
});

/** Sites its server calls, shown to whoever installs it: `api.example.com`, `*.example.com`. */
export const PluginNetwork = z
  .array(
    z
      .string()
      .max(253)
      .regex(
        /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/,
        'a host such as api.example.com',
      ),
  )
  .max(20);
