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

export const extensionsContract = {
  slots: oc
    .errors(COMMON_ERRORS)
    .route({
      method: 'GET',
      path: '/extensions/slots',
      summary: 'Get what extensions show',
      description:
        "What this server's extensions add to the Marketplace (plans and prices), and the Billing page when one bills workspaces",
    })
    .output(
      z.object({
        marketplace: z.array(ExtensionModule).max(20),
        billing: ExtensionModule.nullable(),
      }),
    ),
};
