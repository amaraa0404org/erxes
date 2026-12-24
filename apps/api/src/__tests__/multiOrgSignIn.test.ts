import { authTokens, newId } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { loggedEmails } from '~/modules/email/email';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { PAT_ACME, PAT_GLOBEX, SAM_INITECH, useWorkspaces } from './workspaces.fixture';

/** The members whose reset links are waiting. */
const resetFor = async () =>
  (
    await adminDb()
      .select({ userId: authTokens.userId })
      .from(authTokens)
      .where(eq(authTokens.purpose, 'password_reset'))
  ).map((row) => row.userId);

/** An organisation's own sign-in on a server many share: its employee app names it. */
describe('signing in to one organisation under CORE_MULTI_ORG', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const signIn = (organizationId: string, password = PAT_ACME.password) =>
    t.server.browser().api.auth.signIn({ email: PAT_ACME.email, password, organizationId });

  it('signs in its member, there only', async () => {
    await expect(signIn(t.ids.acme)).resolves.toMatchObject({
      user: { id: t.ids.patAcme },
      organization: { id: t.ids.acme },
    });
    // An organisation where the email has no account is a wrong email or password.
    await expect(signIn(t.ids.globex)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });
    await expect(signIn(newId())).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(signIn(t.ids.acme, 'Not-this-one-1')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('emails a reset link only where an organisation is named', async () => {
    const { api } = t.server.browser();

    await expect(api.auth.requestPasswordReset({ email: PAT_ACME.email })).rejects.toMatchObject({
      code: 'NOT_ENABLED',
    });
    await api.auth.requestPasswordReset({ email: PAT_ACME.email, organizationId: t.ids.acme });
    expect(await resetFor()).toEqual([t.ids.patAcme]);
  });

  it("links emails to the organisation's pages at the one address, under its id", async () => {
    // Earlier resets use the same recipient. Finish those deliveries before testing the new URL.
    await settle();

    const previous = loggedEmails.length;
    const { url } = config.app;

    const linkTo = (to: string, path: string) =>
      loggedEmails.slice(previous).find((email) => email.to === to && email.text?.includes(path))
        ?.text;

    config.app.url = 'https://app.erxes.example';

    try {
      await t.server
        .browser()
        .api.auth.requestPasswordReset({ email: SAM_INITECH.email, organizationId: t.ids.initech });

      const pat = await t.patAtAcme();

      await pat.api.users.invite({ email: 'new@acme.mn' });
      await settle();

      expect(linkTo(SAM_INITECH.email, '/reset-password?token=')).toContain(
        `https://app.erxes.example/o/${encodeURIComponent(t.ids.initech)}/reset-password?token=`,
      );
      expect(linkTo('new@acme.mn', '/accept-invitation?token=')).toContain(
        `https://app.erxes.example/o/${encodeURIComponent(t.ids.acme)}/accept-invitation?token=`,
      );
    } finally {
      config.app.url = url;
    }
  });

  it('takes no organisation id with the setting off', async () => {
    config.auth.multiOrg = false;

    try {
      await expect(signIn(t.ids.acme)).rejects.toMatchObject({ status: 409, code: 'NOT_ENABLED' });
      await expect(
        t.server.browser().api.auth.requestPasswordReset({
          email: PAT_ACME.email,
          organizationId: t.ids.acme,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'NOT_ENABLED' });
      // The only organisation with the email is the one meant.
      await expect(t.server.browser().api.auth.signIn(PAT_GLOBEX)).resolves.toMatchObject({
        organization: { id: t.ids.globex },
      });
      // And nobody has an account of their own.
      await expect(
        t.server.browser().api.personal.start({ email: PAT_ACME.email }),
      ).rejects.toMatchObject({ code: 'NOT_ENABLED' });
    } finally {
      config.auth.multiOrg = true;
    }
  });
});
