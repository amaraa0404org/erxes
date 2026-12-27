import { expect, expectAccessibleInBothThemes, test, unique } from './fixtures';
import { OWNER } from './owner';

test('an owner deletes their workspace, and restores it', async ({ page, api }) => {
  test.slow();

  const name = `Lake House ${unique()}`;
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

  await test.step('it asks who they are, and the name', async () => {
    await page.goto(`/profile/workspaces?delete=${orgId}`);

    const password = dialog.getByLabel('Password', { exact: true });
    const typed = dialog.getByLabel(`Type “${name}”`);

    // Another test of this browser's person may have confirmed a moment ago.
    await expect(password.or(typed)).toBeVisible();

    if (await password.isVisible()) {
      await password.fill(OWNER.password);
      await dialog.getByRole('button', { name: 'Confirm' }).click();
    }

    const remove = dialog.getByRole('button', { name: 'Delete workspace' });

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
