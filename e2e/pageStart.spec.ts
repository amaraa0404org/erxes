import type { Page, Response, Route } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { expect, test, unique } from './fixtures';
import { showInstalled } from './installedPlugins';

const plugin = (name: string, everyPage = false) => ({
  config: { name, path: name },
  icon: 'M4 4h16v16h-16z',
  outline: { icon: 'box', apps: [{ name, path: name, icon: 'box' }], everyPage },
});

/** The plugins whose code the page has asked for so far. */
const askedPlugins = (page: Page) => {
  const asked = new Set<string>();

  page.on('request', (request) => {
    const { host, pathname } = new URL(request.url());

    if (host === 'plugins.e2e.test') asked.add(pathname.replace(/^\/|_ui\.js$/g, ''));
  });

  return () => [...asked].toSorted();
};

test("a page asks for no closed plugin's code before its own data is there", async ({
  page,
  api,
}) => {
  const name = `Ada ${unique()}`;

  await api.customers.create({ firstName: name });
  await showInstalled(page, [plugin('sales'), plugin('calls', true), plugin('hr')]);

  const asked = askedPlugins(page);
  const customers = /\/core\/v1\/customers(\?|$)/;
  const held: Route[] = [];

  await page.route(customers, (route) => {
    held.push(route);
  });

  await page.goto('/contacts/customers');
  await expect.poll(() => held.length).toBeGreaterThan(0);
  // Longer than the pause after which erxes takes a page for finished (pageSettled.ts).
  await page.waitForTimeout(1500);
  expect(asked()).toEqual([]);

  await page.unroute(customers);
  await Promise.all(held.map((route) => route.continue()));
  await expect(page.getByRole('button', { name: `Name ${name}` })).toBeVisible();
  // One with something on every page comes after it; the others wait to be opened.
  await expect.poll(asked).toEqual(['calls']);
});

test("a plugin's page asks for that plugin's code only", async ({ page }) => {
  await showInstalled(page, [plugin('sales'), plugin('hr'), plugin('projects')]);

  const asked = askedPlugins(page);

  await page.goto('/sales');
  await expect.poll(asked).toEqual(['sales']);
  await page.waitForTimeout(1500);
  expect(asked()).toEqual(['sales']);
});

/**
 * The most gzipped JS, in kB, a page may load by the time it is there, also what it asks for while
 * it draws, which bundleBudget.ts can't see. About 15 kB over the size when it was set.
 */
const START_KB = { '/': 915, '/contacts/customers': 925 };

for (const [path, most] of Object.entries(START_KB)) {
  test(`${path} starts within ${most} kB of scripts`, async ({ page }) => {
    const scripts: Response[] = [];
    let last = Date.now();

    page.on('response', (response) => {
      if (response.request().resourceType() !== 'script') return;

      scripts.push(response);
      last = Date.now();
    });

    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    await expect.poll(() => Date.now() - last, { timeout: 20_000 }).toBeGreaterThan(1500);

    test.skip(
      !scripts.some((script) => /\.[0-9a-f]{8,}\.js$/.test(script.url())),
      'a dev server, whose scripts are not the ones people load',
    );

    const sizes = await Promise.all(
      scripts.map(async (script) => ({
        file: new URL(script.url()).pathname,
        kb: gzipSync(await script.body()).length / 1024,
      })),
    );

    const total = Math.round(sizes.reduce((sum, { kb }) => sum + kb, 0));

    const biggest = sizes
      .toSorted((a, b) => b.kb - a.kb)
      .slice(0, 8)
      .map(({ file, kb }) => `${Math.round(kb)} kB ${file}`);

    expect(total, `The biggest scripts:\n${biggest.join('\n')}`).toBeLessThanOrEqual(most);
  });
}
