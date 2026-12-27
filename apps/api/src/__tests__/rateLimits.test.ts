import { describe, expect, it } from 'vite-plus/test';
import { siteOrigin, useCustomers } from './customerAuth.fixture';
import { useTestDatabase } from './db';

/** How many of `count` calls were refused as one too many. */
const refusedAfter = async (count: number, call: (index: number) => Promise<number>) => {
  const statuses = await Promise.all(Array.from({ length: count }, (_, index) => call(index)));

  return statuses.filter((status) => status === 429).length;
};

/** Limits stop whoever floods, not those who share an address or a portal's server with them. */
describe('rate limits', () => {
  useTestDatabase();

  const t = useCustomers();

  const post = async (path: string, ip: string, body: unknown, headers = {}) => {
    const answer = await fetch(t.url(`/core/v1${path}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
      body: JSON.stringify(body),
    });

    await answer.body?.cancel();

    return answer.status;
  };

  const trade = (key: string) => post('/portal-auth/token', '198.51.100.7', { key });

  const signIn = (ip: string) => post('/auth/sign-in', ip, {});

  const contactOn = async (site: 'acme' | 'globex') => {
    const origin = siteOrigin(site);
    const token = await t.tradeKey(t.keys[site], origin);

    return post('/portal/contact', '198.51.100.9', {}, { origin, 'x-portal-token': token });
  };

  it('counts one wrong secret, not every plugin and portal behind its address', async () => {
    expect(await refusedAfter(121, () => trade('an-old-key'))).toBe(1);
    expect(await trade(t.keys.acme)).not.toBe(429);
  });

  it('counts an IPv6 network as one address', async () => {
    expect(await refusedAfter(121, (index) => signIn(`2001:db8:1:2::${index + 1}`))).toBe(1);
    expect(await signIn('2001:db8:1:3::1')).not.toBe(429);
    // The same IPv4 address, however it is written.
    expect(await refusedAfter(120, () => signIn('198.51.100.8'))).toBe(0);
    expect(await signIn('::ffff:198.51.100.8')).toBe(429);
  });

  it('lets an office come from its old address in one minute', async () => {
    expect(
      await refusedAfter(601, () => post('/arrive/finish', '198.51.100.10', { ticket: '' })),
    ).toBe(1);
  });

  it("counts a portal's visitors on that portal alone", async () => {
    expect(await refusedAfter(11, () => contactOn('acme'))).toBe(1);
    expect(await contactOn('globex')).not.toBe(429);
  });

  it("counts the visitors a portal's server names, and the server when it names none", async () => {
    const { secret } = await t
      .owner()
      .portals.createKey({ id: t.sites.outlet, name: 'Server', kind: 'secret' });

    const token = await t.tradeKey(secret, null);

    const contact = (visitor: string | null) =>
      post(
        '/portal/contact',
        '198.51.100.10',
        {},
        {
          'x-portal-token': token,
          ...(visitor && { 'x-visitor-ip': visitor }),
        },
      );

    expect(await refusedAfter(11, () => contact('203.0.113.1'))).toBe(1);
    expect(await contact('203.0.113.2')).not.toBe(429);
    expect(await refusedAfter(11, () => contact(null))).toBe(1);
  });

  it("does not take a browser's word for its address", async () => {
    const token = await t.tradeKey(t.keys.outlet, siteOrigin('outlet'));

    const contact = (index: number) =>
      post(
        '/portal/contact',
        '198.51.100.11',
        {},
        {
          origin: siteOrigin('outlet'),
          'x-portal-token': token,
          'x-visitor-ip': `203.0.113.${index + 10}`,
        },
      );

    expect(await refusedAfter(11, contact)).toBe(1);
  });
});
