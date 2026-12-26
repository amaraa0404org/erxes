import { z } from 'zod';

/** What Profile's menu leaves with the page it opens: the one the person was on. */
export const CameFrom = z.object({ from: z.string() });

export type CameFrom = z.infer<typeof CameFrom>;
