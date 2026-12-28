import { z } from 'zod';

/** The deploys a test made, as every Worker of the test hears of them. */
export const ToldDeploys = z.object({
  /** When each was; the last one runs. */
  times: z.array(z.string()).min(1),
  /** The one whose background core Cloudflare still starts on the code of the deploy before. */
  lags: z.number().nullable(),
  /** What the object that knows the deploys does when it is asked. */
  deploysCore: z.literal(['answers', 'fails', 'hangs']),
});

export type TestDeploys = z.output<typeof ToldDeploys>;
