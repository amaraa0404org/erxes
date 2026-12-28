import { StartAnswer } from '@erxes/core-contract';
import { caller, requestOrgId, withOrg } from '@erxes/core-db';
import { createRouterClient, ORPCError } from '@orpc/server';
import { z } from 'zod';
import { extensionsRouter } from '~/extensions/slots.router';
import { fromBrowser } from '~/http/access';
import { fail } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { authRouter } from '~/modules/auth/auth.router';
import { favoritesRouter } from '~/modules/favorites/favorites.router';
import { licenseRouter } from '~/modules/license/license.router';
import { personalRouter } from '~/modules/personal/personal.router';
import { saasRouter } from '~/modules/plans/plans.router';
import { pluginsRouter } from '~/modules/plugins/plugins.router';
import { supportAccessRouter } from '~/modules/supportAccess/supportAccess.router';
import { viewsRouter } from '~/modules/views/views.router';
import { workspacesRouter } from '~/modules/workspaces/workspaces.router';
import { type CoreContext, unscoped } from '~/orpc';

/** What a page's start asks. Each call passes its procedure's own access rule, as from outside. */
const procedures = (context: CoreContext) =>
  createRouterClient(
    {
      auth: { me: authRouter.me },
      extensions: { slots: extensionsRouter.slots },
      favorites: { list: favoritesRouter.list },
      license: { status: licenseRouter.status },
      personal: { get: personalRouter.get },
      plugins: { list: pluginsRouter.list, session: pluginsRouter.session },
      saas: { plan: saasRouter.plan },
      supportAccess: { settings: supportAccessRouter.settings },
      views: { list: viewsRouter.list },
      workspaces: { list: workspacesRouter.list },
    },
    { context },
  );

/** The answer, or none where the procedure refuses this member. */
const unlessRefused = async <T>(answer: Promise<T>) => {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof ORPCError && error.status < 500) return undefined;

    throw error;
  }
};

/** How long the page's start waits for a part that others don't need. */
const PART_MS = 500;

/** The answer, or none when it is late: the page then asks for that part itself. */
const inTime = async <T>(answer: Promise<T>) => {
  const { promise: late, resolve } = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => resolve(undefined), PART_MS);

  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
};

/** The workspace's own part, read in one transaction, so that its statements travel together. */
const ofWorkspace = (ask: ReturnType<typeof procedures>, page?: string) =>
  withOrg(requestOrgId(), async () => {
    const [me, plugins, license, favorites, supportAccess, views, pluginSession] =
      await Promise.all([
        unlessRefused(ask.auth.me()),
        unlessRefused(ask.plugins.list()),
        unlessRefused(ask.license.status()),
        unlessRefused(ask.favorites.list()),
        unlessRefused(ask.supportAccess.settings()),
        unlessRefused(ask.views.list({})),
        page === undefined ? undefined : inTime(unlessRefused(ask.plugins.session({ name: page }))),
      ]);

    return { me, plugins, license, favorites, supportAccess, views, pluginSession };
  });

/** The person's part spans their workspaces, and the plan may wait on its source: no transaction. */
const ofPerson = async (ask: ReturnType<typeof procedures>) => {
  const [workspaces, person, plan, slots] = await Promise.all([
    inTime(unlessRefused(ask.workspaces.list())),
    inTime(unlessRefused(ask.personal.get())),
    inTime(unlessRefused(ask.saas.plan())),
    inTime(unlessRefused(ask.extensions.slots())),
  ]);

  return { workspaces, person, plan, slots };
};

/** One start is eleven calls' work. A page refused here asks for its parts itself. */
const countStarts = personLimit('start', [{ windowSeconds: 60, max: 60 }]);

export const startRouter = {
  page: unscoped.start.page.handler(async ({ context, input }) => {
    const who = caller('user');

    if (!fromBrowser(who)) throw fail('NOT_ALLOWED', 'This is for a page in a browser');

    await countStarts(context.req?.personal?.accountId ?? who.userId);

    const at = Date.now();
    const ask = procedures(context);
    const [ours, theirs] = await Promise.all([ofWorkspace(ask, input.page), ofPerson(ask)]);

    // The plan says which plugins are installed: until it is there, neither is.
    const plugins = theirs.plan && ours.plugins;

    // Each procedure has encoded its dates already, as this one's output does again.
    return z.encode(StartAnswer, { at, ...ours, ...theirs, plugins });
  }),
};
