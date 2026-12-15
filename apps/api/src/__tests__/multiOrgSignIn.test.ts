import { auditLogs, authTokens, newId, users } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { loggedEmails } from '~/modules/email/email';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { PAT_ACME, PAT_GLOBEX, SAM_INITECH, useWorkspaces } from './workspaces.fixture';

/** Pat's Acme email with no organisation named: what a single address serving every one gets. */
const PAT = { email: PAT_ACME.email, password: PAT_ACME.password };

/** The members whose reset links are waiting. */
const resetFor = async () =>
  (
    await adminDb()
      .select({ userId: authTokens.userId })
      .from(authTokens)
      .where(eq(authTokens.purpose, 'password_reset'))
  ).map((row) => row.userId);

/** Sam, Initech's only member. */
const samAt = async (initech: string) => {
  const [sam] = await adminDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.orgId, initech));

  return sam;
};

describe('signing in under CORE_MULTI_ORG', () => {
  useTestDatabase();

  const t = useWorkspaces();

  it('tells an email several organisations have apart by its password, not the address', async () => {
    const sam = await samAt(t.ids.initech);

    const samFailures = async () =>
      (
        await adminDb()
          .select({ id: auditLogs.id })
          .from(auditLogs)
          .where(
            and(eq(auditLogs.action, 'auth.sign_in_failed'), eq(auditLogs.targetId, sam?.id ?? '')),
          )
      ).length;

    // Sam at Initech has Pat's Acme email, with another password.
    await expect(t.server.browser().api.auth.signIn(PAT)).resolves.toMatchObject({
      organization: { id: t.ids.acme },
    });
    await expect(
      t.server.browser().api.auth.signIn({ ...PAT, password: SAM_INITECH.password }),
    ).resolves.toMatchObject({ organization: { id: t.ids.initech } });
    // Pat's right password is no failed sign-in for Sam.
    expect(await samFailures()).toBe(0);

    // A wrong password says nothing about where the email is a member, and counts for each account.
    await expect(
      t.server.browser().api.auth.signIn({ ...PAT, password: 'Not-either-1' }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(await samFailures()).toBe(1);
  });

  it('lists only the organisations the password opens, then signs in at the one named by id', async () => {
    const id = newId();

    // Pat also has the Acme email and password at Globex.
    await adminDb()
      .insert(users)
      .values({
        id,
        orgId: t.ids.globex,
        email: PAT_ACME.email,
        passwordHash: await hashPassword(PAT_ACME.password),
        role: 'member',
        status: 'active',
      });

    try {
      const browser = t.server.browser();

      await expect(browser.api.auth.signIn(PAT)).resolves.toEqual({
        organizationRequired: true,
        organizations: [
          { id: t.ids.acme, name: 'Acme' },
          { id: t.ids.globex, name: 'Globex' },
        ],
      });
      // Nothing is signed in until one is picked.
      expect(browser.cookie()).toBe('');

      await expect(
        browser.api.auth.signIn({ ...PAT, organizationId: t.ids.globex }),
      ).resolves.toMatchObject({ user: { id }, organization: { id: t.ids.globex } });
      await expect(browser.api.auth.me({})).resolves.toMatchObject({ user: { id } });

      // An id where the email has no account is a wrong email or password.
      await expect(
        t.server.browser().api.auth.signIn({ ...PAT, organizationId: t.ids.initech }),
      ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      await expect(
        t.server.browser().api.auth.signIn({ ...PAT, organizationId: newId() }),
      ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    } finally {
      await adminDb().update(users).set({ email: 'pat-two@globex.mn' }).where(eq(users.id, id));
    }
  });

  it("signs in the home member from an organisation's page that has another email there", async () => {
    await t.linkedPat();

    // A signed-out tab under /o/<Globex>/ names Globex in every call.
    const browser = t.server.browser();
    const globex = browser.inOrg(t.ids.globex);

    await expect(globex.auth.signIn(PAT)).resolves.toMatchObject({
      user: { id: t.ids.patAcme },
      organization: { id: t.ids.acme },
    });
    await expect(globex.auth.me({})).resolves.toMatchObject({
      user: { id: t.ids.patGlobex, email: PAT_GLOBEX.email },
    });
  });

  it('emails a reset link only at the organisation named by id', async () => {
    await t.server.browser().api.auth.requestPasswordReset({
      email: PAT_ACME.email,
      organizationId: t.ids.initech,
    });

    const sam = await samAt(t.ids.initech);

    expect(await resetFor()).toEqual([sam?.id]);

    await t.server.browser().api.auth.requestPasswordReset({ email: PAT_ACME.email });
    expect(await resetFor()).toEqual(expect.arrayContaining([t.ids.patAcme, sam?.id]));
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
        .api.auth.requestPasswordReset({ email: PAT_ACME.email, organizationId: t.ids.initech });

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
      await expect(
        t.server.browser().api.auth.signIn({ ...PAT, organizationId: t.ids.acme }),
      ).rejects.toMatchObject({ status: 409, code: 'NOT_ENABLED' });
      await expect(
        t.server
          .browser()
          .api.auth.requestPasswordReset({ email: PAT.email, organizationId: t.ids.acme }),
      ).rejects.toMatchObject({ status: 409, code: 'NOT_ENABLED' });
      // As before: an email several organisations have needs its organisation's address.
      await expect(t.server.browser().api.auth.signIn(PAT)).rejects.toMatchObject({
        status: 400,
        code: 'ORGANIZATION_REQUIRED',
      });
    } finally {
      config.auth.multiOrg = true;
    }
  });
});
