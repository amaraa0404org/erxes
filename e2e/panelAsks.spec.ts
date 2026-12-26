import type { Page } from '@playwright/test';
import { expect, test, unique } from './fixtures';

const panel = (page: Page) => page.locator('[data-record-side-panel]');
const close = (page: Page) => panel(page).getByRole('button', { name: 'Close', exact: true });
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Leave without saving?' });

const answer = (page: Page, name: 'Keep editing' | 'Leave') =>
  question(page).getByRole('button', { name, exact: true }).click();

test('the panel asks before it drops a half-typed customer', async ({ page, api }) => {
  const other = `Grace ${unique()}`;

  await api.customers.create({ firstName: other });
  await page.goto(`/contacts/customers?searchValue=${encodeURIComponent(other)}`);

  const add = page.getByRole('button', { name: /^Add Customer/ });
  const firstName = panel(page).getByRole('textbox', { name: 'First name' });

  // Nothing typed, or typed and taken back: it closes at once.
  await add.click();
  await firstName.fill('Ada');
  await firstName.fill('');
  await close(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);

  await add.click();
  await firstName.fill('Ada');
  await close(page).click();
  await answer(page, 'Keep editing');
  await expect(firstName).toHaveValue('Ada');

  await firstName.press('Escape');
  await answer(page, 'Keep editing');
  await expect(firstName).toHaveValue('Ada');

  // The bar's Back leaves the page, and the form with it.
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await answer(page, 'Keep editing');
  await expect(firstName).toHaveValue('Ada');

  await page.getByRole('button', { name: `Name ${other}` }).click();
  await answer(page, 'Leave');
  await expect(panel(page).getByRole('heading', { name: other })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test('the panel asks about a custom field until it is saved', async ({ page, api }) => {
  const label = `Size ${unique()}`;
  const name = `Grace ${unique()}`;
  const { id } = await api.customers.create({ firstName: name });

  await api.dataFields.create({
    recordType: 'core.customer',
    key: `size${unique()}`,
    label,
    type: 'text',
  });
  await page.goto(`/contacts/customers?searchValue=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: `Name ${name}` }).click();

  const field = panel(page).getByRole('textbox', { name: label });

  await field.fill('Large');
  await close(page).click();
  await answer(page, 'Keep editing');
  await expect(field).toHaveValue('Large');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => JSON.stringify(await api.customers.get({ id }))).toContain('Large');
  await expect(panel(page).getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await close(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
});

test('the panel asks nothing once an open form is saved', async ({ page, api }) => {
  const name = `Texts ${unique()}`;

  // CallPro is the kind that checks its key with nobody when it is added.
  const { id } = await api.integrations.connect({
    key: 'callpro',
    name,
    keys: { apiKey: 'e2e', from: '72000000' },
  });

  const record = encodeURIComponent(`/detail/core:connection/${id}`);
  const field = panel(page).getByLabel('Name');

  await page.goto(`/contacts/customers?panel=${record}`);
  await expect(field).toHaveValue(name);
  await field.fill(`${name} two`);
  await close(page).click();
  await answer(page, 'Keep editing');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await close(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
  await api.integrations.remove({ key: 'callpro', id });
});

test('the panel still asks after a Save that failed', async ({ page, api }) => {
  const email = `grace-${unique()}@example.com`.toLowerCase();

  await api.customers.create({ firstName: 'Grace', primaryEmail: email });
  await page.goto('/contacts/customers');
  await page.getByRole('button', { name: /^Add Customer/ }).click();
  await panel(page).getByRole('textbox', { name: 'First name' }).fill('Ada');
  await panel(page).getByRole('textbox', { name: 'Email' }).fill(email);
  await panel(page).getByRole('button', { name: 'Create customer' }).click();
  await expect(
    panel(page)
      .getByText(/already/)
      .first(),
  ).toBeVisible();
  await close(page).click();
  await answer(page, 'Leave');
  await expect(panel(page)).toHaveCount(0);
});
