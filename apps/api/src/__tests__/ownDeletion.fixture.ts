import { newId, organizations, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeEach } from 'vite-plus/test';
import { config } from '~/config';
import { loggedEmails } from '~/modules/email/email';
import { adminDb } from './db';
import { confirmByCode, signUp, verifyEmail } from './people';
import { settle } from './settle';
import { useWorkspaces } from './workspaces.fixture';

const names = ['nara', 'bold', 'eve'] as const;

export const rowOf = async (orgId: string) =>
  (await adminDb().select().from(organizations).where(eq(organizations.id, orgId)))[0];

/** Nara with a workspace of her own, who deletes and restores it, and others to work in it. */
export const useOwners = () => {
  const t = useWorkspaces();
  // Workspaces stay from case to case, so each has people of its own.
  const lake = { round: 0 };
  const who = { nara: '', bold: '', eve: '' };

  beforeEach(() => {
    lake.round += 1;

    for (const name of names) who[name] = `${name}@lake${lake.round}.test`;
    config.auth.registration = true;
    loggedEmails.length = 0;
  });

  /** What this case's people were sent, codes aside: the case before may have left some waiting. */
  const sent = () =>
    loggedEmails.filter(
      ({ to, subject }) =>
        to.endsWith(`@lake${lake.round}.test`) && !/^\d{6} is your/.test(subject),
    );

  const mail = async () => {
    await settle();

    return sent()
      .map(({ to, subject }) => `${to}: ${subject}`)
      .toSorted();
  };

  /** Somebody who is a member of `orgId` with this role, on a browser of their own. */
  const memberOf = async (orgId: string, email: string, role: string) => {
    await adminDb()
      .insert(users)
      .values({
        id: newId(),
        orgId,
        email,
        fullName: email.split('@')[0],
        role,
        status: 'active',
      });

    const browser = t.server.browser();

    await verifyEmail(browser.api, email);

    return { ...browser, email };
  };

  /** Nara with a workspace she made a while ago; she confirmed it is her. */
  const nara = async (name = 'Lake House') => {
    const browser = t.server.browser();

    await signUp(browser.api, { email: who.nara, fullName: 'Nara' });

    const { orgId } = await browser.api.personal.create({ name });

    await confirmByCode(browser.api, who.nara);

    return { ...browser, orgId, email: who.nara };
  };

  type Browser = Pick<Awaited<ReturnType<typeof nara>>, 'api'>;

  const remove = ({ api }: Browser, organizationId: string, name = 'Lake House') =>
    api.personal.deleteWorkspace({ organizationId, name });

  const restore = ({ api }: Browser, organizationId: string) =>
    api.personal.restoreWorkspace({ organizationId });

  return { t, who, sent, mail, memberOf, nara, remove, restore };
};
