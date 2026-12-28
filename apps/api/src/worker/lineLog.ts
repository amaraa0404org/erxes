import { withoutValues } from '@erxes/plugin-sdk/logger';

/** pino's numbers, so these lines read as core's do. */
const LEVELS = { info: 30, warn: 40, error: 50 } as const;

const plain = (value: unknown) => {
  const safe = withoutValues(value);

  return safe instanceof Error ? { message: safe.message, stack: safe.stack } : safe;
};

/**
 * JSON lines as core's logger writes them, for the Workers beside core: that one would bring core's
 * settings with it.
 */
export const lineLog = (component: string) => {
  const at = (level: keyof typeof LEVELS) => (facts: Record<string, unknown>, msg: string) => {
    const told = Object.entries(facts).map(([key, value]) => [key, plain(value)] as const);

    process.stdout.write(
      `${JSON.stringify({
        level: LEVELS[level],
        time: Date.now(),
        component,
        ...Object.fromEntries(told),
        msg,
      })}\n`,
    );
  };

  return { info: at('info'), warn: at('warn'), error: at('error') };
};
