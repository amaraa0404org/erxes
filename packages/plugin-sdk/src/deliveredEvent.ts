import { CoreEvent } from '@erxes/core-contract';
import { z } from 'zod';

/** An event core delivered to the plugin's `<api.url>/events` (from its manifest's `subscriptions`). */
export const DeliveredEvent = z.object({
  id: z.string(),
  type: z.string(),
  organizationId: z.string(),
  createdAt: z.string(),
  // The JSON body carries ISO strings, where `CoreEvent` reads the row's dates.
  data: CoreEvent.extend({ occurredAt: z.iso.datetime(), createdAt: z.iso.datetime() }),
  /** When it was due, over 24 hours ago in a closed workspace: write to no person about it now. */
  late: z.iso.datetime().optional(),
});

export type DeliveredEvent = z.infer<typeof DeliveredEvent>;
