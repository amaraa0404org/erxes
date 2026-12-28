import type { PersonalInbox, PersonalNotification } from '@erxes/core-contract';
import type { Page } from '@playwright/test';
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
export const asPersonOfTwo = async (page: Page, home: string) => {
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
    scoped: true,
    homeOrgId: home,
    organizations,
  }));
  await page.route('**/core/v1/personal/inbox*', (route) => route.fulfill({ json: inbox }));

  return `/o/${home}`;
};
