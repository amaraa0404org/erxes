import { expect, expectAccessibleInBothThemes, test, unique } from './fixtures';
import { signUp } from './person';

// Somebody of their own: how many workspaces the owner of the other tests has decides where they land.
test.use({ storageState: { cookies: [], origins: [] } });

test('an owner deletes their workspace, and restores it', async ({ page, api }) => {
  test.slow();

  const id = unique();
  const name = `Lake House ${id}`;
  const password = `E2e-lake-pass-${id}`;

  await signUp(api, { email: `lake-${id}@e2e.test`, password });
  await api.personal.introduce({ fullName: 'Nara Lake' });
  await api.personal.create({ name: `North Shop ${id}` });

  const { orgId } = await api.personal.create({ name });
  const dialog = page.getByRole('dialog');

  await test.step('the only member who leaves can delete it', async () => {
    await page.goto('/profile/workspaces');
    await page.getByRole('button', { name: `More for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Leave workspace' }).click();
    await expect(dialog.getByRole('link')).toHaveText(['Delete workspace']);
    await expectAccessibleInBothThemes(page);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
  });

  await test.step('it asks who they are, then the name', async () => {
    await page.goto(`/profile/workspaces?delete=${orgId}`);
    await dialog.getByLabel('Password', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Confirm' }).click();

    const typed = dialog.getByLabel(`Type “${name}”`);
    const remove = dialog.getByRole('button', { name: 'Delete workspace' });

    await expect(typed).toBeVisible();
    await expect(remove).toBeDisabled();
    await expectAccessibleInBothThemes(page);
    await typed.fill(name.toLowerCase());
    await remove.click();
  });

  const restore = page.getByRole('button', { name: `Restore ${name}` });

  await test.step('it stands in the list, with its last day', async () => {
    await expect(restore).toBeVisible();
    await expect(page.getByText('Deleted by')).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  await test.step('its own page says so, and a link to delete it again shows the list', async () => {
    await page.goto(`/o/${orgId}/`);
    await expect(page.getByRole('heading', { name: `${name} was deleted` })).toBeVisible();
    await page.goto(`/profile/workspaces?delete=${orgId}`);
    await expect(page).toHaveURL(/\/profile\/workspaces$/);
    await expect(dialog).toHaveCount(0);
  });

  await test.step('it comes back', async () => {
    await restore.click();
    await expect(page.getByRole('button', { name: `More for ${name}` })).toBeVisible();
    await expect(restore).toHaveCount(0);
  });
});
