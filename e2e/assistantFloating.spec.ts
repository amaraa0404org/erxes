import { openAssistant } from './assistantPanel';
import { expect, test } from './fixtures';

test('the assistant opens beside the page and covers none of it', async ({ page }) => {
  await page.goto('/contacts/customers');

  const main = page.locator('#main-content');
  const add = page.getByRole('button', { name: /Add Customer/ }).first();

  await expect(add).toBeVisible();

  await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Assistant' });

  await expect(panel).toBeVisible();

  const shown = await main.boundingBox();

  expect((await panel.boundingBox())?.x).toBeGreaterThanOrEqual(
    (shown?.x ?? 0) + (shown?.width ?? 0),
  );
  await add.click({ trial: true });
});

test('the assistant page folds back beside the page it opened from', async ({ page }) => {
  const panel = await openAssistant(page, '/contacts/customers');

  await panel.getByRole('button', { name: 'Open as a page' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(panel).toBeHidden();

  await page.getByRole('button', { name: 'Open in side panel' }).click();
  await expect(page).toHaveURL(/\/contacts\/customers$/);
  await expect(panel).toBeVisible();
});
