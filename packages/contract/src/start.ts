import { type AnySchema, oc } from '@orpc/contract';
import { z } from 'zod';
import { authContract } from './auth';
import { COMMON_ERRORS } from './errors';
import { extensionsContract } from './extensions';
import { favoritesContract } from './favorites';
import { licenseContract } from './license';
import { personalContract } from './personal';
import { saasContract } from './plans';
import { pluginsContract } from './plugins';
import { supportAccessContract } from './supportAccess';
import { viewsContract } from './views';
import { workspacesContract } from './workspaces';

/** What `procedure` answers with; left out when it refused this member. */
const answerOf = <T extends AnySchema>(procedure: { '~orpc': { outputSchema?: T } }) => {
  const { outputSchema } = procedure['~orpc'];

  if (!outputSchema) throw new Error('This procedure answers with nothing');

  return outputSchema;
};

/**
 * A page's first answers in one: each is exactly what its own procedure answers this member, and
 * is missing where that one refuses or is late. The page then asks for it itself, as it does later on.
 */
export const StartAnswer = z
  .object({
    /** The server's clock before it read any of it: a live stream tells what changed since then. */
    at: z.number(),
    me: answerOf(authContract.me),
    workspaces: answerOf(workspacesContract.list),
    person: answerOf(personalContract.get),
    plugins: answerOf(pluginsContract.list),
    plan: answerOf(saasContract.plan),
    license: answerOf(licenseContract.status),
    slots: answerOf(extensionsContract.slots),
    favorites: answerOf(favoritesContract.list),
    supportAccess: answerOf(supportAccessContract.settings),
    /** The saved views of every list, for the sidebars. */
    views: answerOf(viewsContract.list),
    /** The session of the plugin the page belongs to. */
    pluginSession: answerOf(pluginsContract.session),
  })
  .partial();

export type StartAnswer = z.infer<typeof StartAnswer>;

export const startContract = {
  page: oc
    .errors(COMMON_ERRORS)
    .route({
      method: 'POST',
      path: '/start',
      summary: 'Get what a page starts with',
      description:
        "What every page of erxes needs before it shows anything, in one answer: the member, their workspaces and account, the installed plugins, and a session for the plugin the page belongs to. For a member's own browser",
    })
    .input(
      z.object({
        /** The first part of the page's address: the plugin's name on a plugin's page. */
        page: z.string().optional(),
      }),
    )
    .output(StartAnswer),
};
