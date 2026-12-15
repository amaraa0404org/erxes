import { accountLinks, newId, rateLimits, users } from '@erxes/core-db';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { createOrganization } from '~/modules/organizations/organizations.service';
import { adminDb } from './db';
import { useTestServer } from './support';

/**
 * Pat owns Acme and is a plain member of Globex, with a different email and password there.
 * Another person, Sam, has Pat's Acme email at Initech. Globex has its own owner.
 */
export const PAT_ACME = { email: 'pat@acme.mn', password: 'Acme-pass-1', subdomain: 'acme' };
export const PAT_GLOBEX = { email: 'pat@globex.mn', password: 'Globex-pass-1' };
export const SAM_INITECH = { email: 'pat@acme.mn', password: 'Initech-pass-1' };

/** The organisations and members of the fixture, by name. */
export const useWorkspaces = () => {
  const server = useTestServer();
  const ids = { acme: '', globex: '', initech: '', patAcme: '', patGlobex: '', globexOwner: '' };
  const multiOrg = config.auth.multiOrg;

  beforeAll(async () => {
    config.auth.multiOrg = true;

    const acme = await createOrganization({
      subdomain: 'acme',
      name: 'Acme',
      owner: { email: PAT_ACME.email, passwordHash: await hashPassword(PAT_ACME.password) },
    });

    const globex = await createOrganization({
      subdomain: 'globex',
      name: 'Globex',
      owner: { email: 'boss@globex.mn', passwordHash: await hashPassword('Boss-pass-1') },
    });

    const initech = await createOrganization({
      subdomain: 'initech',
      name: 'Initech',
      owner: { email: SAM_INITECH.email, passwordHash: await hashPassword(SAM_INITECH.password) },
    });

    Object.assign(ids, {
      acme: acme.organization.id,
      globex: globex.organization.id,
      initech: initech.organization.id,
      patAcme: acme.owner.id,
      patGlobex: newId(),
      globexOwner: globex.owner.id,
    });

    await adminDb()
      .insert(users)
      .values({
        id: ids.patGlobex,
        orgId: ids.globex,
        email: PAT_GLOBEX.email,
        passwordHash: await hashPassword(PAT_GLOBEX.password),
        role: 'member',
        status: 'active',
      });
  });

  afterAll(() => {
    config.auth.multiOrg = multiOrg;
  });

  // Sign-ins and link attempts share a per-address limit.
  beforeEach(async () => {
    await adminDb().delete(rateLimits);
  });

  // Each case links what it needs.
  afterEach(async () => {
    await adminDb().delete(accountLinks);
  });

  /** A browser signed in as Pat at Acme. */
  const patAtAcme = async () => {
    const browser = server.browser();

    await browser.api.auth.signIn(PAT_ACME);

    return browser;
  };

  /** Pat at Acme, linked to Pat at Globex. */
  const linkedPat = async () => {
    const browser = await patAtAcme();

    await browser.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: PAT_ACME.password });

    return browser;
  };

  return { server, ids, patAtAcme, linkedPat };
};
