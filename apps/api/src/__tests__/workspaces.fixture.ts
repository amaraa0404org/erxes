import {
  accountCodes,
  accountEvents,
  accountMembers,
  accounts,
  newId,
  rateLimits,
  users,
} from '@erxes/core-db';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vite-plus/test';
import { config } from '~/config';
import { hashPassword } from '~/lib/crypto';
import { createOrganization } from '~/modules/organizations/organizations.service';
import { adminDb } from './db';
import { emailedCode, verifyEmail } from './people';
import { useTestServer } from './support';

/**
 * Pat owns Acme and is a plain member of Globex, with a different email and password there.
 * Another person, Sam, owns Initech. Globex has its own owner.
 */
export const PAT_ACME = { email: 'pat@acme.mn', password: 'Acme-pass-1', subdomain: 'acme' };
export const PAT_GLOBEX = { email: 'pat@globex.mn', password: 'Globex-pass-1' };
export const SAM_INITECH = { email: 'sam@initech.mn', password: 'Initech-pass-1' };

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

  // Sign-ins share a per-address limit, and emailed codes one of their own.
  beforeEach(async () => {
    await adminDb().delete(rateLimits);
    await adminDb().delete(accountCodes);
  });

  // Each case starts with nobody having an account.
  afterEach(async () => {
    await adminDb().delete(accountMembers);
    await adminDb().delete(accounts);
  });

  /** A browser signed in as Pat's Acme member, in that organisation only. */
  const patAtAcme = async () => {
    const browser = server.browser();

    await browser.api.auth.signIn(PAT_ACME);

    return browser;
  };

  /** A browser signed in as Pat at Globex, in that organisation only. */
  const patAtGlobex = async (password = PAT_GLOBEX.password) => {
    const browser = server.browser();

    await browser.api.auth.signIn({ email: PAT_GLOBEX.email, password, subdomain: 'globex' });

    return browser;
  };

  /** A browser signed in as Pat, the person: Acme comes with the email they proved. */
  const pat = async () => {
    const browser = server.browser();

    await verifyEmail(browser.api, PAT_ACME.email);

    return browser;
  };

  /** Pat, who added Globex by proving the email they have there. */
  const patEverywhere = async () => {
    const browser = await pat();

    await browser.api.personal.start({ email: PAT_GLOBEX.email });
    await browser.api.personal.claim({
      email: PAT_GLOBEX.email,
      code: emailedCode(PAT_GLOBEX.email),
    });

    return browser;
  };

  return { server, ids, patAtAcme, patAtGlobex, pat, patEverywhere };
};

/** What the accounts' own logs say about one action. */
export const eventsOf = async (action: string) =>
  (await adminDb().select().from(accountEvents)).filter((event) => event.action === action);
