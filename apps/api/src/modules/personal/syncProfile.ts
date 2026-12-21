import type { ProfileChange } from '@erxes/core-contract';
import { users, withOrg } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { fail } from '~/http/errors';
import type { MemberSettings } from '../notifications/delivery';
import { mergeLinks } from '../profile/profile.service';
import { splitFullName } from '../users/userProfile';
import { accessible, type personOf } from './session';

type Person = ReturnType<typeof personOf>;

type IdentityFields = Pick<
  ProfileChange,
  'fullName' | 'firstName' | 'lastName' | 'avatarUrl' | 'phone' | 'description' | 'links'
>;

type DeliveryFields = Pick<
  ProfileChange,
  'notifyByEmail' | 'notifyInBrowser' | 'notificationGroups'
>;

type SyncPatch = IdentityFields & DeliveryFields;

const hasIdentityChange = (input: SyncPatch) =>
  input.fullName !== undefined ||
  input.firstName !== undefined ||
  input.lastName !== undefined ||
  input.avatarUrl !== undefined ||
  input.phone !== undefined ||
  input.description !== undefined ||
  input.links !== undefined;

const hasDeliveryChange = (input: SyncPatch) =>
  input.notifyByEmail !== undefined ||
  input.notifyInBrowser !== undefined ||
  input.notificationGroups !== undefined;

const namePatch = (
  input: IdentityFields,
  current: { firstName: string | null; middleName: string | null; lastName: string | null },
) => {
  const set: Partial<typeof users.$inferInsert> = {};

  if (input.firstName !== undefined || input.lastName !== undefined) {
    const firstName =
      input.firstName === undefined ? current.firstName : input.firstName?.trim() || null;

    const lastName =
      input.lastName === undefined ? current.lastName : input.lastName?.trim() || null;

    set.firstName = firstName;
    set.lastName = lastName;

    if (input.fullName !== undefined) {
      set.fullName = input.fullName?.trim() || null;
    } else {
      set.fullName = [firstName, current.middleName, lastName].filter(Boolean).join(' ') || null;
    }

    return set;
  }

  if (input.fullName !== undefined) {
    const trimmed = input.fullName?.trim() || null;

    set.fullName = trimmed;

    if (trimmed) Object.assign(set, splitFullName(trimmed));
  }

  return set;
};

const mergedSettings = (current: MemberSettings, input: DeliveryFields): MemberSettings => {
  const next: MemberSettings = { ...current };

  if (input.notifyByEmail !== undefined) next.email = input.notifyByEmail;

  if (input.notifyInBrowser !== undefined) next.browser = input.notifyInBrowser;

  if (input.notificationGroups) {
    if ('security' in input.notificationGroups) {
      throw fail('NOT_ALLOWED', 'Security notifications are always on');
    }

    next.groups = { ...current.groups, ...input.notificationGroups };
  }

  return next;
};

/** Applies identity and/or notification updates to one active workspace member. */
export const applyPatchToMember = (orgId: string, userId: string, input: SyncPatch) => {
  const wantsIdentity = hasIdentityChange(input);
  const wantsDelivery = hasDeliveryChange(input);

  if (!wantsIdentity && !wantsDelivery) return Promise.resolve();

  return withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({
        firstName: users.firstName,
        middleName: users.middleName,
        lastName: users.lastName,
        links: users.links,
        notificationSettings: users.notificationSettings,
      })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.status, 'active')))
      .limit(1);

    if (!row) return;

    const set: Partial<typeof users.$inferInsert> = wantsIdentity ? namePatch(input, row) : {};

    if (input.avatarUrl !== undefined) set.avatarUrl = input.avatarUrl;

    if (input.phone !== undefined) set.phone = input.phone?.trim() || null;

    if (input.description !== undefined) set.description = input.description?.trim() || null;

    if (input.links) set.links = mergeLinks(row.links, input.links);

    if (wantsDelivery) set.notificationSettings = mergedSettings(row.notificationSettings, input);

    if (Object.keys(set).length === 0) return;

    await tx
      .update(users)
      .set(set)
      .where(and(eq(users.id, userId), eq(users.status, 'active')));
  });
};

/** Syncs personal profile changes across every currently accessible active workspace. */
export const syncWorkspaces = async (person: Person, input: ProfileChange) => {
  if (!hasIdentityChange(input) && !hasDeliveryChange(input)) return;
  const spaces = await accessible(person);

  await Promise.all(spaces.map((space) => applyPatchToMember(space.orgId, space.userId, input)));
};

/** Applies delivery preferences and fills an empty avatar when connecting an existing workspace. */
export const applyDeliveryToMember = (
  orgId: string,
  userId: string,
  profile: DeliveryFields & { avatarUrl?: string | null },
) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({
        avatarUrl: users.avatarUrl,
        notificationSettings: users.notificationSettings,
      })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.status, 'active')))
      .limit(1);

    if (!row) return;

    const set: Partial<typeof users.$inferInsert> = {
      notificationSettings: mergedSettings(row.notificationSettings, profile),
    };

    if (!row.avatarUrl && profile.avatarUrl) set.avatarUrl = profile.avatarUrl;

    await tx
      .update(users)
      .set(set)
      .where(and(eq(users.id, userId), eq(users.status, 'active')));
  });

/** Clears a personal avatar on linked workspace memberships that still point to it. */
export const clearAvatarFromWorkspaces = async (
  person: Person,
  previousAvatarUrl: string | null,
) => {
  const prefix = `/core/v1/avatars/${person.accountId}`;
  const spaces = await accessible(person);

  await Promise.all(
    spaces.map((space) =>
      withOrg(space.orgId, async (tx) => {
        const [row] = await tx
          .select({ avatarUrl: users.avatarUrl })
          .from(users)
          .where(and(eq(users.id, space.userId), eq(users.status, 'active')))
          .limit(1);

        if (!row?.avatarUrl) return;

        const matchesPersonal =
          row.avatarUrl === prefix ||
          row.avatarUrl.startsWith(`${prefix}?`) ||
          (previousAvatarUrl !== null && row.avatarUrl === previousAvatarUrl);

        if (!matchesPersonal) return;

        await tx
          .update(users)
          .set({ avatarUrl: null })
          .where(and(eq(users.id, space.userId), eq(users.status, 'active')));
      }),
    ),
  );
};
