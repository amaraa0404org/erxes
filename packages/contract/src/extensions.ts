import { oc } from '@orpc/contract';
import { z } from 'zod';
import { COMMON_ERRORS } from './errors';

/** A component of an extension's own web build, which the browser loads from `manifestUrl`. */
const ExtensionModule = z.object({
  /** Its calls go to `/core/v1/x/<extension>`. */
  extension: z.string(),
  manifestUrl: z.string(),
  /** The build's Module Federation name. */
  remote: z.string(),
  module: z.string(),
});

export type ExtensionModule = z.infer<typeof ExtensionModule>;

/** A page about the whole server, at `/server/<extension>/<path>`. */
export const ServerPage = ExtensionModule.extend({
  path: z.string(),
  title: z.object({ en: z.string(), mn: z.string() }),
});

export type ServerPage = z.infer<typeof ServerPage>;

const PluginPrice = z.object({
  /** The plugin's name. */
  code: z.string(),
  amount: z.number().min(0),
  currency: z.string().length(3),
});

export type PluginPrice = z.infer<typeof PluginPrice>;

export const extensionsContract = {
  slots: oc
    .errors(COMMON_ERRORS)
    .route({
      method: 'GET',
      path: '/extensions/slots',
      summary: 'Get what extensions show',
      description:
        "The Marketplace page when an extension draws it, what others add above its plugins and to each plugin's sheet, the Billing page when one bills workspaces, what a workspace has left to use when one counts it, and the extension that takes owners' messages about a closed workspace",
    })
    .output(
      z.object({
        store: ExtensionModule.nullable(),
        marketplace: z.array(ExtensionModule).max(20),
        plugin: z.array(ExtensionModule).max(20),
        billing: ExtensionModule.nullable(),
        credits: ExtensionModule.nullable(),
        /** Its calls go to `/core/v1/x/<contactHost>/appeal`. */
        contactHost: z.string().nullable(),
      }),
    ),
  prices: oc
    .errors(COMMON_ERRORS)
    .route({
      method: 'GET',
      path: '/extensions/prices',
      summary: 'Get plugin prices',
      description:
        "What each plugin costs a month at least, where this server's extension sells them. Empty where none does, or while it doesn't answer",
    })
    .output(z.object({ data: z.array(PluginPrice).max(500) })),
};
