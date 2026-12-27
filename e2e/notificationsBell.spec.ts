import { expect, expectAccessible, test } from './fixtures';
import { asPersonOfTwo } from './personOfTwo';

test('the bell’s unread count is readable and named as shown', async ({ page }) => {
  // Unread notifications, without waiting for something to send them. axe checks a count of
  // two characters or more; a single digit is too short for it to call text.
  await page.route('**/core/v1/notifications/unread-count*', (route) =>
    route.fulfill({ json: { count: 120, bySource: { core: 120 } } }),
  );

  await page.goto('/');

  await expect(page.getByRole('button', { name: 'Notifications, 99+ unread' })).toContainText(
    '99+',
  );
  await expectAccessible(page);
});

test('the panel of a person in several workspaces is readable and works by keyboard', async ({
  page,
  api,
}) => {
  const { homeOrgId } = await api.workspaces.list();

  await page.goto(`${await asPersonOfTwo(page, homeOrgId)}/`);
  await page.getByRole('button', { name: 'Notifications, 4 unread' }).press('Enter');

  const panel = page.getByRole('dialog', { name: 'Notifications' });

  await expect(panel.getByRole('region', { name: 'Lake House' })).toBeVisible();
  await expect(panel.getByRole('region', { name: 'Гоби Кашемир' })).toBeVisible();

  const invitation = panel.getByRole('article', { name: 'Invitation to Northwind' });

  await expect(invitation).toContainText('from Nomin');
  await expect(invitation.getByRole('button', { name: 'Join' })).toBeVisible();
  await expectAccessible(page);

  // The first press asks; the focus stays, so the second takes it back.
  const decline = invitation.getByRole('button', { name: 'Decline', exact: true });

  await decline.press('Enter');
  await expect(invitation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(decline).toBeFocused();
});

test('the page of a person in several workspaces is readable', async ({ page, api }) => {
  const { homeOrgId } = await api.workspaces.list();

  await page.goto(`${await asPersonOfTwo(page, homeOrgId)}/notifications?workspace=all`);

  const nav = page.getByRole('navigation', { name: 'Inboxes' });

  await expect(nav.getByRole('link', { name: /Гоби Кашемир/ })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Invitation to Northwind' })).toBeVisible();
  await expectAccessible(page);
});
