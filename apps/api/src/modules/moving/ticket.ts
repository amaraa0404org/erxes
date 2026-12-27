import { newId, usedTokens, withSystem } from '@erxes/core-db';
import { z } from 'zod';
import { signJwt, verifyJwt } from '~/lib/signing';

/**
 * What a workspace's old address tells today's about the browser it sends there: whose session it
 * holds, or who signed out. Good once, for a minute, and only in the form that address sends.
 */

const TICKET = { typ: 'erxes-move+jwt', audience: 'erxes-move' };

const SECONDS = 60;

const Moving = z.object({
  org: z.string().min(1),
  /** The member signed in there, and the sign-in it goes on as. */
  member: z
    .object({
      id: z.string().min(1),
      version: z.number(),
      session: z.string().min(1),
      /** Unix seconds of that sign-in. */
      since: z.number(),
    })
    .optional(),
  /** The member who signed out there, and when. */
  left: z.object({ id: z.string().min(1), at: z.number() }).optional(),
});

export type Moving = z.infer<typeof Moving>;

export const ticketFor = (moving: Moving) =>
  signJwt({ ...moving }, { ...TICKET, jti: newId(), expiresInSeconds: SECONDS });

const Ticket = Moving.extend({ jti: z.string().min(1), exp: z.number() });

/** What a ticket says; null for a forged, foreign or late one. */
export const readTicket = (ticket: string) => verifyJwt(ticket, Ticket, TICKET).catch(() => null);

/** Whether this is the ticket's first use. */
export const spend = async ({ jti, exp }: z.infer<typeof Ticket>) => {
  const first = await withSystem('a moving browser’s ticket', (tx) =>
    tx
      .insert(usedTokens)
      .values({ jti: `move:${jti}`, expiresAt: new Date(exp * 1000) })
      .onConflictDoNothing()
      .returning({ jti: usedTokens.jti }),
  );

  return first.length > 0;
};
