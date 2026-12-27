import { isSpanContextValid, SpanStatusCode, trace } from '@opentelemetry/api';
import { lineWithoutValues, LOG_REDACT, withoutValues } from '@erxes/plugin-sdk/logger';
import { ORPCError } from '@orpc/server';
import pino, { type LoggerOptions } from 'pino';
import { config } from '~/config';
import { closedDoorOf } from '~/http/closedDoor';
import { onWorkers } from '~/lib/platform';

/**
 * JSON lines on stdout. With tracing on (src/instrumentation.ts) each line
 * written inside a span carries `trace_id` and `span_id`.
 */
export const loggerOptions: LoggerOptions = {
  level: config.log.level,
  // Read from the active span on every line, so it works however pino was
  // loaded (@opentelemetry/instrumentation-pino only patches `require`).
  mixin: () => {
    const span = trace.getActiveSpan()?.spanContext();

    return span && isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {};
  },
  // Shared with plugins' loggers.
  redact: LOG_REDACT,
  hooks: {
    // oRPC's logging plugin logs every error a procedure throws. A 4xx or a closed
    // organisation's 503 is an answer to the caller, not a failure: it goes out at info with its
    // code. Any other error goes out without the values of a statement that failed.
    logMethod(args, method) {
      const [first, ...rest] = args;

      if (first instanceof ORPCError && (first.status < 500 || closedDoorOf(first))) {
        this.info({ code: first.code, status: first.status }, first.message);

        return;
      }

      method.call(this, lineWithoutValues(first), ...rest);
    },
  },
};

/** A Worker has no file descriptors for pino to write to; its stdout goes to the Worker's logs. */
const destination = () => {
  if (onWorkers) return process.stdout;

  return config.log.pretty ? pino.transport({ target: 'pino-pretty' }) : undefined;
};

/**
 * The process logger. Requests log through `req.log` (Express) or
 * `context.log` (procedures); background work through
 * `logger.child({ component })`.
 */
export const logger = pino(loggerOptions, destination());

const tracer = trace.getTracer('erxes-core');

/**
 * Runs background work (an event consumer's batch, the cleanup) in its own
 * span, so its queries and log lines share one trace.
 */
export const traced = <T>(name: string, run: () => Promise<T>) =>
  tracer.startActiveSpan(name, async (span) => {
    try {
      return await run();
    } catch (error) {
      const safe = withoutValues(error);

      span.recordException(safe instanceof Error ? safe : String(safe));
      span.setStatus({ code: SpanStatusCode.ERROR });

      throw error;
    } finally {
      span.end();
    }
  });
