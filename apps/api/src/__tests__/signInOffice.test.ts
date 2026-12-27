import { rateLimits } from '@erxes/core-db';
import { like } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { repeat } from './people';
import { SAM_INITECH, useWorkspaces } from './workspaces.fixture';

const OFFICE = '198.51.100.20';

/** How `times` of these calls at once were answered, each answer once. */
const answersOf = async (times: number, call: () => Promise<number>) => [
  ...new Set(await Promise.all(Array.from({ length: times }, call))),
];

/** `rounds` times a hundred calls, each hundred a minute after the last. */
const minutes = async (rounds: number, call: () => Promise<number>) => {
  const answers = new Set<number>();

  await repeat(rounds, async () => {
    await adminDb()
      .delete(rateLimits)
      .where(like(rateLimits.key, `%sign-in:${OFFICE}`));

    for (const answer of await answersOf(100, call)) answers.add(answer);
  });

  return [...answers];
};

/** Many people behind one address, at nine in the morning. */
describe('an office that signs in together', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const post = (path: string, body: unknown) =>
    fetch(t.server.url(`/core/v1${path}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': OFFICE },
      body: JSON.stringify(body),
    }).then(({ status }) => status);

  const signIn = () => post('/auth/sign-in', { ...SAM_INITECH, organizationId: t.ids.initech });

  const guess = () => post('/auth/sign-in', {});

  it('is let in, and gets as many wrong tries as if nobody had come', async () => {
    expect(await answersOf(30, signIn)).toEqual([200]);
    expect(await minutes(3, guess)).toEqual([400]);
    expect(await minutes(1, guess)).toEqual([429]);
  });

  it('can’t have codes emailed to everybody', async () => {
    let asked = 0;

    const ask = () => {
      asked += 1;

      return post('/personal/start', { email: `stranger-${asked}@example.test` });
    };

    expect(await minutes(3, ask)).toEqual([200]);
    expect(await minutes(1, ask)).toEqual([429]);
  });
});
