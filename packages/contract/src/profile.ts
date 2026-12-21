import { ACCOUNT_MEMBER_KINDS, LANGUAGES } from '@erxes/core-db/enums';
import { accounts } from '@erxes/core-db/schema';
import { oc } from '@orpc/contract';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { AssistantProvider } from './assistantProvider';
import { AssistantModelId } from './assistantSend';
import { Appearance, AppearanceChange } from './authAppearance';
import { DESCRIPTION_MAX, Id, ImageAddress, isoDate, PhoneNumber } from './common';
import { COMMON_ERRORS, ERRORS } from './errors';
import { TimeZone } from './money';
import { NotificationDelivery } from './notificationGroups';
import { UserLinkName } from './values';

const { HOME_SESSION_REQUIRED, NOT_ENABLED } = ERRORS;

const base = oc.errors({ ...COMMON_ERRORS, HOME_SESSION_REQUIRED });

/** Most memberships a profile lists: an account has one per organisation. */
export const PROFILE_MEMBERSHIPS_MAX = 100;

/** A membership that reaches this profile now, and whether the profile is its own or shared to it. */
const ProfileMembership = z.object({
  orgId: z.string(),
  name: z.string(),
  userId: z.string(),
  kind: z.enum(ACCOUNT_MEMBER_KINDS),
});

const ProfileLinks = z.record(z.string(), z.string());
const ProfileNotificationGroups = z.record(z.string(), NotificationDelivery);

/**
 * The signed-in person's own profile and preferences, the same whichever organisation is
 * selected. A choice left unset reads as its default.
 */
export const Profile = createSelectSchema(accounts, {
  appearance: Appearance,
  links: ProfileLinks,
  notificationGroups: ProfileNotificationGroups,
  createdAt: isoDate,
  updatedAt: isoDate,
})
  .pick({
    fullName: true,
    firstName: true,
    lastName: true,
    avatarUrl: true,
    phone: true,
    description: true,
    links: true,
    timezone: true,
    language: true,
    appearance: true,
    notifyByEmail: true,
    notifyInBrowser: true,
    notificationGroups: true,
    assistantBody: true,
    assistantColor: true,
    assistantExpression: true,
    assistantProvider: true,
    assistantModel: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    /** The organisation of the membership this browser signed in as: the profile's home. */
    homeOrgId: z.string(),
    /** The memberships whose sessions open this profile, the home one first. */
    memberships: z.array(ProfileMembership).max(PROFILE_MEMBERSHIPS_MAX),
  });

export type Profile = z.infer<typeof Profile>;

const Name = z.string().trim().max(200).nullable();

/** A change to the profile: fields left out stay, null clears a name, zone, language or model. */
export const ProfileChange = z
  .object({
    fullName: Name.optional(),
    firstName: Name.optional(),
    lastName: Name.optional(),
    avatarUrl: ImageAddress.nullable().optional(),
    phone: PhoneNumber.nullable().optional(),
    description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
    links: z.partialRecord(UserLinkName, z.string().trim().max(500).nullable()).optional(),
    timezone: TimeZone.nullable().optional(),
    language: z.enum(LANGUAGES).nullable().optional(),
    appearance: AppearanceChange.optional(),
    notifyByEmail: z.boolean().optional(),
    notifyInBrowser: z.boolean().optional(),
    notificationGroups: z
      .record(z.string().regex(/^[a-z][a-z0-9_]*$/), NotificationDelivery)
      .optional(),
    assistantBody: createSelectSchema(accounts).shape.assistantBody.optional(),
    assistantColor: createSelectSchema(accounts).shape.assistantColor.optional(),
    assistantExpression: createSelectSchema(accounts).shape.assistantExpression.optional(),
    assistantProvider: AssistantProvider.nullable().optional(),
    assistantModel: AssistantModelId.nullable().optional(),
  })
  .refine(
    (change) =>
      (change.assistantProvider === undefined) === (change.assistantModel === undefined) &&
      (change.assistantProvider === null) === (change.assistantModel === null),
    'assistantProvider and assistantModel are set together',
  );

export type ProfileChange = z.infer<typeof ProfileChange>;

/** The personal profile: resolved from the browser's own sign-in, never from input. */
export const profileContract = {
  get: base
    .route({
      method: 'GET',
      path: '/profile',
      summary: 'Get my profile',
      description:
        "The signed-in person's own profile and preferences, from the membership this browser signed in as, whichever organisation `X-Erxes-Org` selects. Made on first use from that member's name and choices. 403 HOME_SESSION_REQUIRED for an API key, an app, an agent or a plugin",
    })
    .output(Profile),
  update: base
    .route({
      method: 'PATCH',
      path: '/profile',
      summary: 'Change my profile',
      description:
        'Change names, time zone, language, appearance, notification delivery and the personal assistant’s look and model; fields left out stay. Membership details in each organisation stay as they are. 403 HOME_SESSION_REQUIRED for an API key, an app, an agent or a plugin',
    })
    .input(ProfileChange)
    .output(Profile),
  share: base
    .errors({ NOT_ENABLED })
    .route({
      method: 'POST',
      path: '/profile/share',
      summary: 'Use my profile in a linked organisation',
      description:
        'Signing in as your member in a linked organisation opens this profile too, until that organisation is unlinked or the member there is reset or disabled. That member’s own profile stays, unchanged, for when the share ends. From the organisation this browser signed in to. 404 NOT_FOUND when the organisation is not linked; 409 TAKEN when another member there uses this profile; 409 NOT_ENABLED without CORE_MULTI_ORG; 403 HOME_SESSION_REQUIRED from a linked organisation, an API key, an app, an agent or a plugin',
    })
    .input(z.object({ organizationId: Id }))
    .output(Profile),
  unshare: base
    .route({
      method: 'POST',
      path: '/profile/unshare',
      summary: 'Stop using my profile in an organisation',
      description:
        'Your member in that organisation, this browser’s own included, goes back to its own profile; this profile stays with its other members. From the organisation this browser signed in to. 404 NOT_FOUND when this profile is not shared there; 403 HOME_SESSION_REQUIRED from a linked organisation, an API key, an app, an agent or a plugin',
    })
    .input(z.object({ organizationId: Id }))
    .output(Profile),
};
