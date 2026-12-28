/** Field names whose values never reach a log line, in core and in plugins. */
const SECRET_FIELDS = [
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'clientSecret',
  'secretAccessKey',
  'apiKey',
  'signature',
  // Payment gateway credentials (the `secret()` keys of their integration definitions).
  'terminalKey',
  'checksumKey',
  'accountId',
  'appPassword',
  'secretKey',
  'privateKey',
  'appSecret',
  'pageToken',
  'verifyToken',
  'sealed',
];

/**
 * pino's `redact` paths: the request's credentials and other addresses (pino-http's `req` and
 * `res`), and the secret fields at the top of a line and one level down (`{ input: { password } }`).
 * `pino({ redact: LOG_REDACT })`; a new secret field name goes here.
 */
export const LOG_REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  // Addresses whose query can hold search words, names and one-time codes.
  'req.query',
  'req.headers.referer',
  'res.headers.location',
  ...SECRET_FIELDS.flatMap((field) => [field, `*.${field}`]),
];

/** A request as pino's serializers are given it; `raw` is Express's, which knows its proxies. */
interface LoggedRequest {
  method: string;
  url: string | URL;
  headers: Record<string, unknown>;
  remoteAddress?: string;
  raw?: object;
}

/**
 * A request and its answer as a log line shows them, for `pinoHttp({ serializers })`: which address
 * was called, from where and with what, and the status. Every other header and the query, which can
 * hold search words, names and one-time codes, stay out.
 */
export const requestSerializers = {
  req: ({ method, url, headers, remoteAddress, raw }: LoggedRequest) => ({
    method,
    url: String(url).split('?')[0] ?? '',
    ip: raw && 'ip' in raw ? raw.ip : remoteAddress,
    userAgent: headers['user-agent'],
  }),
  res: ({ statusCode }: { statusCode: number }) => ({ statusCode }),
};

const hasAll = (error: Error, keys: string[]) => keys.every((key) => key in error);

/** Drizzle's: its message, and `params`, hold every value of the statement. */
const isFailedQuery = (error: Error): error is Error & { query: string } =>
  hasAll(error, ['query', 'params']);

/** Postgres's own (`pg`): `detail` and `where` repeat values, and so do some messages. */
const isDatabaseError = (error: Error): error is Error & { code: string } =>
  hasAll(error, ['code', 'detail']);

/**
 * Classes of errors whose message quotes names only: tables, columns, constraints, and what our
 * own functions raise (P0001), which name plugins, jobs and ids.
 */
const NAMES_ONLY = /^(?:23|40|42(?!601)|55|P0001)/;

/** What of Postgres's error names no value. */
const DATABASE_FACTS = ['name', 'code', 'severity', 'schema', 'table', 'column', 'constraint'];

const messageOf = (error: Error) => {
  if (isFailedQuery(error)) return `Failed query: ${error.query}`;

  if (isDatabaseError(error) && !NAMES_ONLY.test(error.code))
    return error.message.replace(/"[^]*"/, '"…"');

  return error.message;
};

const keeps = (error: Error, key: string) => {
  if (isFailedQuery(error)) return key !== 'params';

  return isDatabaseError(error) ? DATABASE_FACTS.includes(key) : true;
};

/** A message and what it reads as without values: an error may repeat the message of its cause. */
type Said = [message: string, safe: string];

/** How many causes are followed: one may lead back to itself. */
const DEEPEST = 8;

/** What Postgres refused, wherever in the causes: of a cause, a log line shows only what it says. */
const refusalIn = (
  error: unknown,
  depth = 0,
): { code: string; constraint: unknown } | undefined => {
  if (!(error instanceof Error) || depth > DEEPEST) return undefined;

  return isDatabaseError(error)
    ? { code: error.code, constraint: 'constraint' in error ? error.constraint : undefined }
    : refusalIn(error.cause, depth + 1);
};

const cleaned = (error: Error, depth: number): { error: Error; said: Said[] } => {
  const said: Said[] = [];

  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);

    if (!(value instanceof Error)) return value;

    if (depth > DEEPEST) return undefined;

    const inner = cleaned(value, depth + 1);

    said.push(...inner.said);

    return inner.error;
  };

  const cause = clean(error.cause);

  const facts = Object.entries(error).flatMap(([key, value]) =>
    key !== 'cause' && keeps(error, key) ? [[key, clean(value)] as const] : [],
  );

  const without = (text: string) =>
    said.reduce((rest, [message, safe]) => rest.replaceAll(message, safe), text);

  const safe = without(messageOf(error));

  if (safe !== error.message) said.unshift([error.message, safe]);

  const copy = new Error(safe, cause === undefined ? undefined : { cause });
  const kind: unknown = Object.getPrototypeOf(error);

  // A call that timed out or was aborted throws a `DOMException`: its class reads the name from
  // inside the error, which a copy lacks, so whoever reads the copy's name would get an error.
  if (error instanceof DOMException) copy.name = error.name;
  else if (kind instanceof Object) Object.setPrototypeOf(copy, kind);

  Object.assign(copy, Object.fromEntries(facts));
  copy.stack = error.stack === undefined ? undefined : without(error.stack);

  return { error: copy, said };
};

/**
 * What was thrown, without the values of the statement that failed: they are what people typed
 * (names, emails, phones). The statement's text, Postgres's code, the constraint and the stack
 * stay, also in its causes. For wherever an error is written down.
 */
export const withoutValues = (error: unknown): unknown => {
  if (!(error instanceof Error)) return error;

  const database = refusalIn(error.cause);
  const safe = cleaned(error, 0).error;

  return database ? Object.assign(safe, { database }) : safe;
};

/** What a log line was given first, for pino's `logMethod` hook: its errors `withoutValues`. */
export const lineWithoutValues = (line: unknown) => {
  if (line instanceof Error) return withoutValues(line);

  if (typeof line !== 'object' || !line) return line;

  const facts = Object.entries(line);

  if (!facts.some(([, value]) => value instanceof Error)) return line;

  return Object.fromEntries(facts.map(([key, value]) => [key, withoutValues(value)] as const));
};
