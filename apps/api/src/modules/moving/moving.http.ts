import { orgBasePath, ownPage } from '@erxes/core-contract/workspacePaths';
import express, { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { isCrossSiteWrite } from '~/http/crossSite';
import { fail } from '~/http/errors';
import { memberSessionOf } from '~/http/memberSessions';
import { memberOf } from '~/http/members';
import { oldNameIn, oldNameOf, workspaceNamed } from '~/http/oldAddress';
import { originOf } from '../oauth/oauthClients';
import { arriveWith } from './arrive';
import { whoLeft } from './left';
import { movedSettings } from './movedSettings';
import { arrivingPage, FIELD, leavingPage } from './pages';
import { opensPage, pageNow, shownAs } from './pagesAt';
import { readTicket, ticketFor } from './ticket';

/**
 * Workspaces that had an address of their own (`APP_URLS_RETIRED`), whose people come to the one
 * all share now. What programs ask for is answered at the old address for good; a person's page
 * goes on to today's, with their session and what their browser kept, and nothing is asked.
 */

/** Whose session the old address holds, or who signed out there. */
const whoMoves = async (req: Request, org: string) => {
  const claims = await memberSessionOf(req, org);

  if (claims?.org === org && (await memberOf(org, claims.sub, claims.sv, claims.sid))) {
    const { sub: id, sv: version, sid: session, auth_time: since = claims.iat } = claims;

    return { member: { id, version, session, since } };
  }

  const left = await whoLeft(req, org);

  if (left) return { left: { id: left.id, at: left.at } };

  // Ended from elsewhere: it ends nothing here, and says whose the things this browser kept are.
  return claims ? { left: { id: claims.sub, at: 0 } } : {};
};

const leave = async (req: Request, res: Response, next: NextFunction) => {
  const name = oldNameOf(req);

  if (!name || !opensPage(req)) return next();

  const shown = shownAs(req);

  if (shown === 'part') return res.status(404).end();

  const { url: origin } = config.app;
  const org = await workspaceNamed(name);

  res.set('Cache-Control', 'no-store');

  // As any address of a workspace nobody has.
  if (!org) return res.redirect(302, `${origin}${orgBasePath(name)}/`);

  const to = pageNow(req.originalUrl, { orgId: org, at: originOf(req) });

  if (shown === 'link') return res.redirect(302, `${origin}${to}`);

  return leavingPage(res, {
    origin,
    to,
    ticket: await ticketFor({ org, ...(await whoMoves(req, org)) }),
  });
};

const Moved = z.object({
  ticket: z.string().max(4000),
  to: z.string().max(16_000),
  kept: z.record(z.string(), z.string()),
});

/** What the first page posts: `moved=<json>` as plain text, which any browser sends unasked. */
const movedOf = (body: unknown) => {
  try {
    return Moved.parse(JSON.parse(z.string().parse(body).slice(`${FIELD}=`.length)));
  } catch {
    return null;
  }
};

const arrive = async (req: Request, res: Response) => {
  const moved = movedOf(req.body);
  const name = oldNameIn(req.get('origin') ?? '');
  const org = moved && name && (await workspaceNamed(name));
  const to = ownPage(moved?.to ?? '/') ?? '/';

  // Not from an old address, as the browser says: a link to the page, that signs nobody in.
  if (!org) return res.redirect(303, to);

  const { ticket, kept } = moved;

  return arrivingPage(res, {
    org,
    to,
    ticket: (await readTicket(ticket))?.org === org ? ticket : '',
    theme: kept['erxes:ui:theme'],
    ...movedSettings(org, kept),
  });
};

const Finish = z.object({ ticket: z.string().max(4000) });

const finish = async (req: Request, res: Response) => {
  if (isCrossSiteWrite(req)) throw fail('CROSS_SITE', 'Cross-site request blocked');

  const { data } = Finish.safeParse(req.body);

  res.set('Cache-Control', 'no-store').json(await arriveWith(req, res, data?.ticket ?? ''));
};

export const movingRouter = Router();

movingRouter.use(leave);

movingRouter.post('/core/v1/arrive', express.text({ limit: '6mb' }), arrive);

movingRouter.post('/core/v1/arrive/finish', express.json({ limit: '16kb' }), finish);
