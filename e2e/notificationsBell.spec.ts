import type { PersonalInbox, PersonalNotification } from '@erxes/core-contract';
import type { Page } from '@playwright/test';
import { expect, expectAccessible, test } from './fixtures';
import { pretendAnswer } from './pretendAnswer';

const notification = (
  orgId: string,
  title: string,
  fields: Partial<PersonalNotification> = {},
): PersonalNotification => ({
  id: `${orgId}-${title}`,
  orgId,
  source: 'core',
  kind: 'core.chat.mentioned',
  title,
  body: 'Can you look at the quote for Monday?',
  link: null,
  data: {},
  priority: 'normal',
  entityType: null,
  entityId: null,
  actorType: 'user',
  actorId: 'sara',
  actorName: 'Sara Chen',
  actorAvatarUrl: null,
  pluginName: null,
  pluginIcon: null,
  readAt: null,
  createdAt: new Date().toISOString(),
  ...fields,
});

/**
 * Makes the owner a person of two workspaces, theirs and another, invited to a third. Answers the
 * address of theirs.
 */
const asPersonOfTwo = async (page: Page, home: string) => {
  const inbox: PersonalInbox = {
    workspaces: [
      {
        orgId: home,
        name: 'Lake House',
        logoUrl: null,
        unread: 2,
        notifications: [
          notification(home, 'Sara Chen mentioned you'),
          notification(home, 'Email sending is halted', {
            priority: 'high',
            actorType: 'system',
          }),
          notification(home, 'A customer was assigned to you', {
            readAt: new Date().toISOString(),
          }),
        ],
      },
      {
        orgId: 'gobi',
        name: 'Гоби Кашемир',
        logoUrl: null,
        unread: 1,
        notifications: [notification('gobi', 'A deal was won')],
      },
    ],
    invitations: [
      {
        orgId: 'northwind',
        organization: 'Northwind',
        logoUrl: null,
        role: 'Member',
        inviter: 'Nomin',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ],
    browser: false,
  };

  const organizations = inbox.workspaces.map(({ orgId, name, logoUrl }) => ({
    orgId,
    name,
    logoUrl,
    role: 'Owner',
    userId: `u-${orgId}`,
    owner: false,
    signIn: null,
  }));

  await pretendAnswer(page, 'workspaces', () => ({
    personal: true,
    homeOrgId: home,
    organizations,
  }));
  await page.route('**/core/v1/personal/inbox*', (route) => route.fulfill({ json: inbox }));

  return `/o/${home}`;
};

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
