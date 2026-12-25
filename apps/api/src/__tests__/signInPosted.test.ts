import { afterEach, describe, expect, it } from 'vite-plus/test';
import { useExtensions } from '~/extensions/extensions';
import { useTestDatabase } from './db';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

describe('signing in through a service that posts its answer', () => {
  useTestDatabase();

  const t = useWorkspaces();

  afterEach(() => useExtensions([]));

  it('takes an answer the service posts, as SAML does', async () => {
    const answers: (string | null | undefined)[] = [];

    useExtensions([
      {
        name: 'test',
        signIn: [
          {
            kind: 'redirect',
            id: 'saml',
            label: 'SAML',
            start: async ({ state }) => ({ url: `https://idp.test/sso?RelayState=${state}` }),
            finish: async ({ form }) => {
              answers.push(form?.get('SAMLResponse'));

              return { subject: 'saml-pat', email: PAT_ACME.email, emailVerified: true };
            },
          },
        ],
      },
    ]);

    const started = await fetch(t.server.url('/core/v1/sign-in/saml'), { redirect: 'manual' });
    const attempt = started.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const state = new URL(started.headers.get('location') ?? '').searchParams.get('RelayState');

    const post = (query: string, cookie: string, RelayState = state ?? '') =>
      fetch(t.server.url(`/core/v1/sign-in/saml/callback${query}`), {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie },
        body: new URLSearchParams({ SAMLResponse: '"><script>+/=', RelayState }),
      });

    // From the service's site the browser leaves the cookie out, so erxes' own page posts it again.
    const first = await post('', '');
    const page = await first.text();

    expect(first.status).toBe(200);
    expect(page).toContain('/core/v1/sign-in/saml/callback?again=1');
    expect(page).toContain('value="&quot;&gt;&lt;script&gt;+/="');
    expect(answers).toEqual([]);

    const forged = await post('?again=1', attempt, 'someone-elses');

    expect(forged.headers.get('location')).toContain('started+somewhere+else');

    const second = await post('?again=1', attempt);

    expect(second.headers.getSetCookie().join()).toContain('erxes_session=');
    expect(answers).toEqual(['"><script>+/=']);

    // A browser that lost the cookie ends on the sign-in page, not in a circle.
    expect((await post('?again=1', '')).headers.get('location')).toContain('problem=');
  });
});
