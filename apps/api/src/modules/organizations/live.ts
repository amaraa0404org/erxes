import { organizations } from '@erxes/core-db';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';

/** Organisations that are not deleted: the only ones a lookup across organisations finds. */
export const notDeleted = isNull(organizations.deletedAt);

/** One that is there, or deleted and not over its last day yet. */
export const stillThere = or(notDeleted, gt(organizations.purgeAt, sql`now()`));

/** The organisation at a subdomain, any case; a deleted one there no longer counts. */
export const atSubdomain = (subdomain: string) =>
  and(notDeleted, eq(sql`lower(${organizations.subdomain})`, subdomain.toLowerCase()));
