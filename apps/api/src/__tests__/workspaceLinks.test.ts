import { auditLogs, newId, users } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { adminDb, currentToken, useTestDatabase } from './db';
import { PAT_ACME, PAT_GLOBEX, SAM_INITECH, useWorkspaces } from './workspaces.fixture';

describe('linking organisations to one browser session', () => {
  useTestDatabase();

  const t = useWorkspaces();

  it('lists only the home organisation until another is linked', async () => {
    const pat = await t.patAtAcme();

    await expect(pat.api.workspaces.list({})).resolves.toEqual({
      enabled: true,
      billingEnabled: false,
      homeOrgId: t.ids.acme,
      organizations: [{ orgId: t.ids.acme, name: 'Acme', role: 'Owner', userId: t.ids.patAcme }],
    });
    await expect(pat.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      status: 403,
      code: 'WORKSPACE_UNAVAILABLE',
    });
  });

  it('links after proving both members, keeping each member id and role', async () => {
    const pat = await t.patAtAcme();
    const cookie = pat.cookie();

    await expect(
      pat.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: PAT_ACME.password }),
    ).resolves.toMatchObject({
      homeOrgId: t.ids.acme,
      organizations: [
        { orgId: t.ids.acme, role: 'Owner', userId: t.ids.patAcme },
        { orgId: t.ids.globex, name: 'Globex', role: 'Member', userId: t.ids.patGlobex },
      ],
    });
    // Linking leaves the sign-in as it was.
    expect(pat.cookie()).toBe(cookie);

    const there = await pat.inOrg(t.ids.globex).auth.me({});

    expect(there.user.id).toBe(t.ids.patGlobex);
    expect(there.organization.id).toBe(t.ids.globex);
    expect((await pat.api.auth.me({})).user.id).toBe(t.ids.patAcme);

    // Both organisations' audit logs record it.
    const entries = await adminDb()
      .select({ orgId: auditLogs.orgId, targetId: auditLogs.targetId })
      .from(auditLogs)
      .where(eq(auditLogs.action, 'auth.workspace_linked'));

    expect(entries).toEqual(
      expect.arrayContaining([
        { orgId: t.ids.acme, targetId: t.ids.patAcme },
        { orgId: t.ids.globex, targetId: t.ids.patGlobex },
      ]),
    );
  });

  it('never links by email alone: both passwords are proved', async () => {
    const pat = await t.patAtAcme();

    await expect(
      pat.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: 'not-it' }),
    ).rejects.toMatchObject({ status: 400, code: 'WRONG_PASSWORD' });
    await expect(
      pat.api.workspaces.link({
        ...PAT_GLOBEX,
        password: PAT_ACME.password,
        currentPassword: PAT_ACME.password,
      }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    // Sam at Initech has Pat's email: the same email is someone else without their password.
    await expect(
      pat.api.workspaces.link({
        email: PAT_ACME.email,
        password: PAT_ACME.password,
        currentPassword: PAT_ACME.password,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(
      pat.api.workspaces.link({
        email: 'nobody@nowhere.mn',
        password: 'whatever-1',
        currentPassword: PAT_ACME.password,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });

    // Wrong passwords count toward the other member's lockout.
    const failures = await adminDb()
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.action, 'auth.sign_in_failed'), eq(auditLogs.targetId, t.ids.patGlobex)),
      );

    expect(failures).toHaveLength(1);
    expect((await pat.api.workspaces.list({})).organizations).toHaveLength(1);
  });

  it('asks which organisation when the email is in several, and links the one named', async () => {
    const pat = await t.patAtAcme();
    const proof = { ...SAM_INITECH, currentPassword: PAT_ACME.password };

    // The home organisation is never the other one.
    await expect(
      pat.api.workspaces.link({ ...proof, organizationId: t.ids.acme }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(
      pat.api.workspaces.link({ ...proof, organizationId: t.ids.initech }),
    ).resolves.toMatchObject({ organizations: [{ orgId: t.ids.acme }, { orgId: t.ids.initech }] });

    await adminDb()
      .insert(users)
      .values({
        id: newId(),
        orgId: t.ids.globex,
        email: 'twice@x.mn',
        passwordHash: await hashPassword('Twice-pass-1'),
        role: 'member',
        status: 'active',
      });
    await adminDb()
      .insert(users)
      .values({
        id: newId(),
        orgId: t.ids.initech,
        email: 'twice@x.mn',
        passwordHash: await hashPassword('Twice-pass-1'),
        role: 'member',
        status: 'active',
      });
    await expect(
      pat.api.workspaces.link({
        email: 'twice@x.mn',
        password: 'Twice-pass-1',
        currentPassword: PAT_ACME.password,
      }),
    ).rejects.toMatchObject({ code: 'ORGANIZATION_REQUIRED' });
  });

  it("asks for the other member's authenticator code when they have two-factor sign-in", async () => {
    const globex = t.server.browser();

    await globex.api.auth.signIn(PAT_GLOBEX);

    const setup = await globex.api.auth.twoFactorSetup({});

    await globex.api.auth.twoFactorEnable({ code: codeAt(setup.secret, currentStep()) });

    const pat = await t.patAtAcme();
    const proof = { ...PAT_GLOBEX, currentPassword: PAT_ACME.password };

    await expect(pat.api.workspaces.link(proof)).rejects.toMatchObject({
      code: 'TWO_FACTOR_REQUIRED',
    });
    await expect(pat.api.workspaces.link({ ...proof, code: '000000' })).rejects.toMatchObject({
      code: 'WRONG_CODE',
    });
    await expect(
      pat.api.workspaces.link({ ...proof, code: codeAt(setup.secret, currentStep() + 1) }),
    ).resolves.toMatchObject({ organizations: [{}, { orgId: t.ids.globex }] });

    await globex.api.auth.twoFactorDisable({ password: PAT_GLOBEX.password });
  });

  it('never joins a member linked to someone else, nor two members of one organisation', async () => {
    const pat = await t.linkedPat();

    // Sam (Initech) knows the password of Pat's Globex member: that proves Globex, not Acme.
    const sam = t.server.browser();

    await sam.api.auth.signIn({ ...SAM_INITECH, subdomain: 'initech' });
    await expect(
      sam.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: SAM_INITECH.password }),
    ).rejects.toMatchObject({ status: 409, code: 'ALREADY_LINKED' });
    await expect(sam.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });

    // Pat's account has a Globex member already.
    await expect(
      pat.api.workspaces.link({
        email: 'boss@globex.mn',
        password: 'Boss-pass-1',
        currentPassword: PAT_ACME.password,
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_LINKED' });
  });

  it('unlinks: the session no longer works there', async () => {
    const pat = await t.linkedPat();

    await expect(pat.api.workspaces.unlink({ organizationId: t.ids.acme })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      pat.api.workspaces.unlink({ organizationId: t.ids.initech }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      pat.api.workspaces.unlink({ organizationId: t.ids.globex }),
    ).resolves.toMatchObject({ organizations: [{ orgId: t.ids.acme }] });
    await expect(pat.inOrg(t.ids.globex).tags.list({ type: 'customer' })).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
  });

  it('links and unlinks only from the home organisation, in a browser session', async () => {
    const pat = await t.linkedPat();
    const proof = { ...PAT_GLOBEX, currentPassword: PAT_ACME.password };

    await expect(pat.inOrg(t.ids.globex).workspaces.link(proof)).rejects.toMatchObject({
      status: 403,
      code: 'HOME_SESSION_REQUIRED',
    });
    await expect(
      pat.inOrg(t.ids.globex).workspaces.unlink({ organizationId: t.ids.globex }),
    ).rejects.toMatchObject({ code: 'HOME_SESSION_REQUIRED' });
    // The list reads the home session from any tab.
    await expect(pat.inOrg(t.ids.globex).workspaces.list({})).resolves.toMatchObject({
      homeOrgId: t.ids.acme,
    });

    const bearer = t.server.client(await currentToken(t.ids.patAcme, t.ids.acme));

    await expect(bearer.workspaces.link(proof)).rejects.toMatchObject({
      code: 'HOME_SESSION_REQUIRED',
    });
  });

  it('is off without CORE_MULTI_ORG, and the original session works as before', async () => {
    const pat = await t.linkedPat();

    config.auth.multiOrg = false;

    try {
      await expect(pat.api.workspaces.list({})).resolves.toEqual({
        enabled: false,
        billingEnabled: false,
        homeOrgId: t.ids.acme,
        organizations: [{ orgId: t.ids.acme, name: 'Acme', role: 'Owner', userId: t.ids.patAcme }],
      });
      await expect(pat.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
        code: 'WORKSPACE_UNAVAILABLE',
      });
      await expect(
        pat.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: PAT_ACME.password }),
      ).rejects.toMatchObject({ status: 409, code: 'NOT_ENABLED' });
      expect((await pat.api.auth.me({})).user.id).toBe(t.ids.patAcme);
      expect((await pat.inOrg(t.ids.acme).auth.me({})).user.id).toBe(t.ids.patAcme);
    } finally {
      config.auth.multiOrg = true;
    }
  });
});
