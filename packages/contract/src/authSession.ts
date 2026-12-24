import { z } from 'zod';
import { Appearance } from './authAppearance';
import { Organization } from './organizations';
import { User } from './users';

/** A signed-in member, in one organisation. */
export const Session = z.object({
  user: User,
  organization: Organization,
  /** What the member may do (actions); owners have every one. */
  permissions: z.array(z.string()),
  /** False until the member sets one: a SaaS owner arrives signed in from erxes.io without one. */
  hasPassword: z.boolean(),
  appearance: Appearance,
});

export type Session = z.infer<typeof Session>;
