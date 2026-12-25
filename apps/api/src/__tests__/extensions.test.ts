import type { Extension } from '@erxes/extension';
import { accountCodes } from '@erxes/core-db';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { useExtensions } from '~/extensions/extensions';
import { loadExtensions } from '~/extensions/loadExtensions';
import { adminDb, useTestDatabase } from './db';
import { signUp, verifyEmail } from './people';
import { useWorkspaces } from './workspaces.fixture';

const file = (name: string) => `${import.meta.dirname}/extensions/${name}.ts`;

describe('sign-in and accounts of a server’s own code', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const registration = config.auth.registration;
  const seen: string[] = [];

  /** What a company writes for itself, without changing core. */
  const company: Extension = {
    name: 'company',
    signIn: [
      {
        kind: 'password',
        id: 'staff',
        label: 'Staff number',
        loginLabel: 'Staff number',
        check: async ({ login, password }) =>
          login === '1001' && password === 'pin'
            ? {
                subject: login,
                email: 'staff@company.test',
                emailVerified: true,
                fullName: 'Staff',
              }
            : null,
      },
      {
        kind: 'redirect',
        id: 'sso',
        label: 'Company SSO',
        claims: (email) => email.endsWith('@managed.test'),
        start: async () => ({ url: 'https://sso.company.test/' }),
        finish: async () => ({ subject: '1', email: 'x@managed.test', emailVerified: true }),
      },
    ],
    accounts: {
      mayCreate: async ({ email }) => (email.endsWith('@blocked.test') ? false : undefined),
      created: async ({ email }) => void seen.push(`account ${email}`),
    },
    workspaces: {
      created: async ({ name, email }) => void seen.push(`workspace ${name} ${email}`),
      requiredSignIn: async ({ orgId }) => (orgId === t.ids.globex ? 'sso' : null),
    },
  };

  beforeEach(async () => {
    config.auth.registration = true;
    seen.length = 0;
    useExtensions([company]);
    await adminDb().delete(accountCodes);
  });
  afterEach(() => {
    config.auth.registration = registration;
    useExtensions([]);
  });

  it('checks a login and password its own way', async () => {
    const browser = t.server.browser();

    const signIn = (password: string) =>
      browser.api.auth.signInWithMethod({ method: 'staff', login: '1001', password });

    await expect(signIn('wrong')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });

    // The first time makes the account.
    await expect(signIn('pin')).resolves.toEqual({ personal: true });

    await expect(signIn('pin')).resolves.toEqual({ personal: true });
    // The next time it is the same account's.
    expect(await browser.api.personal.sessions({})).toHaveLength(2);
    await expect(
      browser.api.auth.signInWithMethod({ method: 'sso', login: 'a', password: 'b' }),
    ).rejects.toMatchObject({ code: 'SIGN_IN_UNAVAILABLE' });
  });

  it('sends the emails it manages to their own sign-in, from every way in', async () => {
    const { api } = t.server.browser();
    const email = 'dana@managed.test';
    const redirect = `/core/v1/sign-in/sso?email=${encodeURIComponent(email)}`;

    await expect(api.personal.start({ email })).resolves.toEqual({ redirect });
    await expect(api.auth.signIn({ email, password: 'Any-pass-1' })).resolves.toEqual({ redirect });
    await expect(api.personal.verify({ email, code: '123456' })).rejects.toMatchObject({
      code: 'SIGN_IN_UNAVAILABLE',
    });
  });

  it('decides who may have an account and hears about new ones', async () => {
    const { api } = t.server.browser();

    await expect(verifyEmail(api, 'someone@blocked.test')).rejects.toMatchObject({
      code: 'NOT_ENABLED',
    });
    await signUp(api, { email: 'fine@example.test', fullName: 'Fine' });
    await api.personal.create({ name: 'Fine Goods' });
    expect(seen).toEqual(['account fine@example.test', 'workspace Fine Goods fine@example.test']);
  });

  it('closes a workspace until the person signs in as it asks', async () => {
    const pat = await t.patEverywhere();

    expect((await pat.api.personal.get({})).organizations).toMatchObject([
      { name: 'Acme', signIn: null },
      { name: 'Globex', signIn: { label: 'Company SSO', url: '/core/v1/sign-in/sso' } },
    ]);
    await expect(pat.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patAcme } });
  });

  it('refuses two sign-in methods with one id, keeping what ran before', () => {
    expect(() => useExtensions([company, { ...company, name: 'copy' }])).toThrow(/staff/);
  });

  it('is loaded from the files the server is given', async () => {
    const [plain, made] = await loadExtensions([file('plain'), file('made')]);

    expect(plain).toEqual({ name: 'plain' });
    expect(made).toMatchObject({ name: 'made', signIn: [{ kind: 'redirect', id: 'keycloak' }] });
    await expect(loadExtensions([file('nameless')])).rejects.toThrow(/nameless.ts: export/);
  });
});
