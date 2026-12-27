import type { Page } from '@playwright/test';
import { expect, expectAccessible, test } from './fixtures';

const home = (page: Page) =>
  page.getByRole('banner').first().getByRole('link', { name: 'Home', exact: true });

const back = (page: Page) => page.getByRole('link', { name: 'Back', exact: true });

test('Home is one click away, and Back returns to the page before it', async ({ page }) => {
  await page.goto('/contacts/companies');
  await home(page).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(home(page)).toHaveAttribute('aria-current', 'page');
  await expectAccessible(page);

  await back(page).click();
  await expect(page).toHaveURL(/\/contacts\/companies/);
  await expect(home(page)).not.toHaveAttribute('aria-current');
});

test('a click for a new tab opens Home there and leaves this page', async ({ page, context }) => {
  await page.goto('/contacts/companies');

  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    home(page).click({ modifiers: ['ControlOrMeta'] }),
  ]);

  await expect(home(tab)).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/\/contacts\/companies/);
});

test('Home on Profile opens the workspace’s, and Back returns to Profile', async ({ page }) => {
  await page.goto('/profile');
  await home(page).click();
  await expect(home(page)).toHaveAttribute('aria-current', 'page');
  await back(page).click();
  await expect(page).toHaveURL(/\/profile$/);
});

test('Home asks before it leaves a changed role', async ({ page }) => {
  await page.goto('/settings/roles');
  await page.getByRole('link', { name: 'New role' }).click();
  await page.getByRole('checkbox', { name: 'Can do — See customers and companies' }).click();
  await home(page).click();

  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));

  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/settings\/roles\/new$/);
  await home(page).click();
  await ask.getByRole('button', { name: 'Leave' }).click();
  await expect(home(page)).toHaveAttribute('aria-current', 'page');
});
