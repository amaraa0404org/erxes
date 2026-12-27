import { organizations, type Transaction, users } from '@erxes/core-db';
import { and, asc, eq } from 'drizzle-orm';

/** Its owners who sign in, the first one first; never another organisation's. */
export const ownersOf = (tx: Transaction, orgId: string) =>
  tx
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .innerJoin(organizations, and(eq(organizations.id, users.orgId), eq(organizations.id, orgId)))
    .where(
      and(
        eq(users.role, 'owner'),
        eq(users.status, 'active'),
        eq(users.canSignIn, true),
        eq(users.isSupport, false),
      ),
    )
    .orderBy(asc(users.createdAt), asc(users.id));
