import { accountSessions } from '@erxes/core-db';
import { describe, expect, it } from 'vite-plus/test';
import { auth } from '~/modules/personal/betterAuth';
import { adminDb, useTestDatabase } from './db';
import { useWorkspaces } from './workspaces.fixture';

/** Core reads a session itself, in one trip: it has to be what Better Auth's own tables answer. */
describe('reading who a session is', () => {
  useTestDatabase();

  const t = useWorkspaces();

  it('answers what Better Auth itself reads', async () => {
    await t.pat();
    await adminDb().update(accountSessions).set({ method: 'google', confirmedAt: new Date() });

    const [session] = await adminDb().select().from(accountSessions);
    const { adapter } = await auth.get().$context;

    const read = (operator: 'eq' | 'in') =>
      adapter.findOne({
        model: 'session',
        where: [
          operator === 'eq'
            ? { field: 'token', value: session?.token ?? '' }
            : { field: 'token', operator, value: [session?.token ?? ''] },
        ],
        join: { user: true },
      });

    const ours = await read('eq');

    // The same question asked another way goes through Better Auth's tables.
    expect(ours).toEqual(await read('in'));
    expect(ours).toMatchObject({
      id: session?.id,
      method: 'google',
      user: { email: 'pat@acme.mn' },
    });
  });

  it('knows no session by a token that is not there', async () => {
    const { adapter } = await auth.get().$context;

    expect(
      await adapter.findOne({
        model: 'session',
        where: [{ field: 'token', value: 'nobody' }],
        join: { user: true },
      }),
    ).toBeNull();
  });
});
