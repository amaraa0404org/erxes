import type { Page } from '@playwright/test';
import { expect, expectAccessibleInBothThemes, test } from './fixtures';
import { eveningAt, type OldWorkspace, oldWorkspace, signOutAt } from './oldWorkspace';

// Browsers of people who have only worked at their workspace's old address.
test.use({ storageState: { cookies: [], origins: [] } });

const COMPANIES = '/contacts/companies?searchValue=Lake';

const menu = (page: Page) => page.getByRole('button', { name: 'Account menu' });

const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign in', exact: true });

const now = (baseURL: string | undefined, { orgId }: OldWorkspace, path: string) =>
  `${baseURL}/o/${orgId}${path}`;

const signIn = async (page: Page, { owner }: OldWorkspace) => {
  await page.getByRole('textbox', { name: 'Email' }).fill(owner.email);
  await page.getByLabel('Password', { exact: true }).fill(owner.password);
  await signInButton(page).click();
};

test('a member goes on at the new address where they were, as they had it', async ({
  page,
  baseURL,
}) => {
  test.slow();

  const workspace = await oldWorkspace();
  const bookmark = `${workspace.old}${COMPANIES}`;
  const dark = page.locator('html.dark');

  await eveningAt(page, workspace, { 'erxes:ui:theme': 'dark', 'erxes:ui:language': 'mn' });

  await test.step('the bookmark opens the same page: signed in, dark, in Mongolian', async () => {
    await page.goto(bookmark);
    await expect(page).toHaveURL(now(baseURL, workspace, COMPANIES));
    await expect(page.getByRole('link', { name: 'Компаниуд' }).first()).toBeVisible();
    await expect(dark).toHaveCount(1);
  });

  await test.step('it does so every day, over nothing they chose since', async () => {
    await page.evaluate(() => localStorage.setItem('erxes:ui:theme', JSON.stringify('light')));
    await page.goto(bookmark);
    await expect(page).toHaveURL(now(baseURL, workspace, COMPANIES));
    await expect(page.getByRole('link', { name: 'Компаниуд' }).first()).toBeVisible();
    await expect(dark).toHaveCount(0);
  });

  await test.step('a page renamed since opens too', async () => {
    await page.goto(`${workspace.old}/settings/plugins`);
    await expect(page).toHaveURL(new RegExp(`/o/${workspace.orgId}/marketplace`));
  });

  await test.step('and is no stop on the way back', async () => {
    await page.goto(now(baseURL, workspace, '/products'));
    await page.goto(bookmark);
    await expect(page).toHaveURL(now(baseURL, workspace, COMPANIES));
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/o/${workspace.orgId}/products`));
  });
});

test('somebody in two workspaces stays in both, each with its own password', async ({
  page,
  context,
  baseURL,
}) => {
  test.slow();

  const [one, two] = await Promise.all([oldWorkspace(), oldWorkspace()]);
  const other = await context.newPage();

  await eveningAt(page, one);
  await eveningAt(other, two);
  await Promise.all([page.goto(`${one.old}/products`), other.goto(`${two.old}/products`)]);

  await expect(page).toHaveURL(new RegExp(`/o/${one.orgId}/products`));
  await expect(other).toHaveURL(new RegExp(`/o/${two.orgId}/products`));
  await expect(menu(page)).toBeVisible();
  await expect(menu(other)).toBeVisible();

  await menu(page).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(signInButton(page)).toBeVisible();

  await other.reload();
  await expect(menu(other)).toBeVisible();
  await page.goto(now(baseURL, two, '/products'));
  await expect(menu(page)).toBeVisible();
});

test('a member of one workspace is a stranger in another, until they sign in there', async ({
  page,
  baseURL,
}) => {
  test.slow();

  const [one, two] = await Promise.all([oldWorkspace(), oldWorkspace()]);
  const next = `/o/${two.orgId}/products`;

  await eveningAt(page, two);
  await signOutAt(page, two);
  await eveningAt(page, one);
  await page.goto(`${one.old}/products`);
  await expect(menu(page)).toBeVisible();

  for (const address of [
    `${two.old}/products`,
    `${baseURL}${next}`,
    `${baseURL}/sign-in?next=${encodeURIComponent(next)}`,
  ]) {
    await page.goto(address);
    await expect(page.getByRole('heading', { name: two.name })).toBeVisible();
    await expect(signInButton(page)).toBeVisible();
  }

  await signIn(page, one);
  await expect(page.getByRole('alert')).toBeVisible();
  await signIn(page, two);
  await expect(page).toHaveURL(new RegExp(next));
  await expect(menu(page)).toBeVisible();

  await page.goto(now(baseURL, one, '/products'));
  await expect(menu(page)).toBeVisible();
});

test('somebody signed out signs in at their workspace, to the page asked for', async ({
  page,
  baseURL,
}) => {
  test.slow();

  const workspace = await oldWorkspace();

  // They have worked here before: no welcome steps.
  await eveningAt(page, workspace);
  await signOutAt(page, workspace);

  await page.goto(`${workspace.old}${COMPANIES}`);
  await expect(page).toHaveURL(now(baseURL, workspace, COMPANIES));
  await expect(page.getByRole('heading', { name: workspace.name })).toBeVisible();
  await expectAccessibleInBothThemes(page);

  await signIn(page, {
    ...workspace,
    owner: { ...workspace.owner, password: 'Not-the-password-1' },
  });
  await expect(page.getByRole('alert')).toBeVisible();

  await signIn(page, workspace);
  await expect(page).toHaveURL(now(baseURL, workspace, COMPANIES));
  await expect(menu(page)).toBeVisible();
});

test('nobody after them is them, wherever they signed out', async ({ page, context, baseURL }) => {
  test.slow();

  const workspace = await oldWorkspace();
  const bookmark = `${workspace.old}/products`;

  await eveningAt(page, workspace);
  await page.goto(bookmark);
  await expect(menu(page)).toBeVisible();

  await test.step('signed out at the old address', async () => {
    const left = await context.newPage();

    await signOutAt(left, workspace);
    await page.goto(now(baseURL, workspace, '/products'));
    await expect(signInButton(page)).toBeVisible();
    await page.goto(bookmark);
    await expect(signInButton(page)).toBeVisible();
  });

  await test.step('signed out at the new one', async () => {
    await signIn(page, workspace);
    await expect(menu(page)).toBeVisible();
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(signInButton(page)).toBeVisible();
    await page.goto(bookmark);
    await expect(signInButton(page)).toBeVisible();
  });
});

test('a name nobody has says the same as a workspace nobody has', async ({ page, baseURL }) => {
  const { old } = await oldWorkspace();

  await page.goto(`${baseURL}/o/nobody/`);
  await page.waitForLoadState('networkidle');

  const said = await page.locator('body').innerText();

  expect(said).not.toBe('');

  await page.goto(`${old.replace(/moved-\w+/, 'nobody')}/products`);
  await page.waitForLoadState('networkidle');
  expect(await page.locator('body').innerText()).toBe(said);
});
