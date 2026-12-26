import { newId, notifications } from '@erxes/core-db';
import type { Extension } from '@erxes/extension';
import { adminDb } from './db';

/** Someone with an account and no workspace yet. */
export const NARA = { email: 'nara@example.test', fullName: 'Nara' };

/** Notifies a member `count` times, each a minute after the one before; answers the ids. */
export const notify = async (
  orgId: string,
  userId: string,
  title: string,
  extra: Partial<typeof notifications.$inferInsert> = {},
  count = 1,
) => {
  const rows = Array.from({ length: count }, (_, index) => ({
    id: newId(),
    orgId,
    userId,
    source: 'core',
    kind: 'core.customer.assigned',
    title,
    actorType: 'system' as const,
    createdAt: new Date(Date.now() - (count - index) * 60_000),
    ...extra,
  }));

  await adminDb().insert(notifications).values(rows);

  return rows.map((row) => row.id);
};

/** An extension under which `orgId()` opens only after its company's own sign-in. */
export const ownSignInAt = (orgId: () => string): Extension => ({
  name: 'company',
  signIn: [
    {
      kind: 'redirect',
      id: 'company-sso',
      label: 'Company',
      claims: () => false,
      start: async () => ({ url: 'https://sso.example' }),
      finish: async () => ({ subject: '1', email: 'pat@globex.mn', emailVerified: true }),
    },
  ],
  workspaces: {
    requiredSignIn: async (asked) => (asked.orgId === orgId() ? 'company-sso' : null),
  },
});
