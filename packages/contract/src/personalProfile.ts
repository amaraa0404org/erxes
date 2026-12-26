import { LANGUAGES } from '@erxes/core-db/enums';
import { accounts } from '@erxes/core-db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { AssistantProvider } from './assistantProvider';
import { AssistantModelId } from './assistantSend';
import { Appearance, AppearanceChange } from './authAppearance';
import { DESCRIPTION_MAX, ImageAddress, isoDate, PhoneNumber } from './common';
import { TimeZone } from './money';
import { NotificationDelivery } from './notificationGroups';
import { Username } from './username';
import { UserLinkName } from './values';

/** A person's own profile and preferences, the same in every workspace. An unset choice reads as its default. */
export const PersonalProfile = createSelectSchema(accounts, {
  appearance: Appearance,
  links: z.record(z.string(), z.string()),
  notificationGroups: z.record(z.string(), NotificationDelivery),
  createdAt: isoDate,
  updatedAt: isoDate,
}).pick({
  username: true,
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
});

const Name = z.string().trim().max(200).nullable();

/** A change to the profile: fields left out stay, null clears a name, zone, language or model. */
export const ProfileChange = z
  .object({
    username: Username.optional(),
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
