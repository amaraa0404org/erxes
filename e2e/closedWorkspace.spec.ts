import type { SubscriptionInfo } from '@erxes/core-contract';
import type { Page } from '@playwright/test';
import { openAssistant } from './assistantPanel';
import { type coreClient, expect, expectAccessible, test } from './fixtures';
import { asPersonOfTwo } from './personOfTwo';

/** What core still answers a member of a closed workspace (`CLOSED_ALLOWED`), and the person. */
const ANSWERED = /\/core\/v1\/(start|extensions\/slots|workspaces|auth\/me|personal\/.*)(\?|$)/;

/** Closes and opens the page's workspace, as core's answers say it: other tests work in it. */
const standing = async (
  page: Page,
  api: ReturnType<typeof coreClient>,
  owners: SubscriptionInfo['owners'] = [],
) => {
  const plan = await api.saas.plan({});
  let closed = false;

  await page.route(/\/core\/v1\//, async (route) => {
    const { pathname } = new URL(route.request().url());

    if (!closed || ANSWERED.test(pathname)) return route.fallback();

    if (pathname === '/core/v1/plan')
      return route.fulfill({ json: { ...plan, organizationStatus: 'suspended', owners } });

    return route.fulfill({
      status: 403,
      json: { defined: true, code: 'ORGANIZATION_DISABLED', status: 403, message: 'Closed' },
    });
  });

  return {
    close: () => {
      closed = true;
    },
    open: () => {
      closed = false;
    },
  };
};

const buttons = (page: Page) =>
  page
    .getByRole('banner')
    .first()
    .locator('button, a')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label') ?? each.textContent));

test('a closed workspace keeps what works, and the rest is back when it opens', async ({
  page,
  api,
}) => {
  await page.clock.install();

  const { homeOrgId } = await api.workspaces.list();
  const address = await asPersonOfTwo(page, homeOrgId);
  const workspace = await standing(page, api);
  const assistant = await openAssistant(page, `${address}/contacts/companies`);
  const closedPage = page.getByText('This workspace is closed');

  await expect(assistant).toBeVisible();

  const before = await buttons(page);

  workspace.close();
  // Longer than the page goes without asking for the plan.
  await page.clock.fastForward('05:01');
  await expect(closedPage).toBeVisible();
  await expect(assistant).toBeHidden();
  expect(await buttons(page)).toEqual([
    'Back',
    expect.stringContaining('workspace menu'),
    expect.stringContaining('Notifications'),
    'Account menu',
  ]);
  await expectAccessible(page);

  // The shortcuts went with their buttons.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('ControlOrMeta+j');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(assistant).toBeHidden();

  await page.getByRole('button', { name: /workspace menu/ }).click();
  await expect(page.getByRole('menuitem', { name: /Гоби Кашемир/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Leave workspace' })).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: /^(Home|Invite people|Marketplace|Settings)$/ }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');

  workspace.open();
  await page.clock.fastForward('00:31');
  await expect(closedPage).toBeHidden();
  await expect(assistant).toBeVisible();
  expect(await buttons(page)).toEqual(before);
});

test('a member without an account of their own keeps Back and their menu, and sees whom to ask', async ({
  page,
  api,
}) => {
  const workspace = await standing(page, api, [
    { id: 'nara', fullName: 'Nara Lake', email: 'nara@lake.test', avatarUrl: null },
    { id: 'bold', fullName: null, email: 'bold@lake.test', avatarUrl: null },
  ]);

  workspace.close();
  await page.goto('/contacts/companies');
  await expect(page.getByText('This workspace is closed')).toBeVisible();
  expect(await buttons(page)).toEqual(['Back', 'Account menu']);

  const owners = page.getByRole('list', { name: 'Owners' });

  await expect(owners.getByRole('listitem')).toHaveCount(2);
  await expect(owners.getByText('Nara Lake')).toBeVisible();
  await expect(owners.getByRole('link', { name: 'bold@lake.test' })).toHaveAttribute(
    'href',
    'mailto:bold@lake.test',
  );
  await expectAccessible(page);
});

test('an invitation to a closed workspace says so', async ({ page }) => {
  await page.route('**/core/v1/auth/invitation?*', (route) =>
    route.fulfill({
      status: 503,
      json: {
        defined: true,
        code: 'WORKSPACE_PAUSED',
        status: 503,
        message: 'This workspace is closed for now',
      },
    }),
  );
  await page.goto('/accept-invitation?token=waiting.secret');
  await expect(
    page.getByRole('heading', { name: 'This workspace is closed for now' }),
  ).toBeVisible();
  await expectAccessible(page);
});
