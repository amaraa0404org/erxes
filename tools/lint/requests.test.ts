import { RuleTester } from 'vite-plus/lint/plugins-dev';
import { describe, it } from 'vite-plus/test';
import {
  noHostStateRule,
  noHttpObjectRule,
  noKeptPromiseRule,
  noModulePoolRule,
} from './requests.ts';

RuleTester.describe = describe;

RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

tester.run('core/no-host-state', noHostStateRule, {
  valid: ['const answers = keptFor<string>(60_000);'],
  invalid: [
    {
      code: "import { perHost } from '@erxes/core-db';",
      errors: [{ messageId: 'gone' }],
    },
    { code: 'const run = () => host.runInHost(current, work);', errors: [{ messageId: 'gone' }] },
  ],
});

tester.run('core/no-module-pool', noModulePoolRule, {
  valid: [
    'const backup = async () => { const pool = new Pool({ max: 1 }); await pool.end(); };',
    'const own = () => openPool({ max: 5 });',
    'const cars = new CarPool();',
  ],
  invalid: [
    { code: 'const pool = new Pool({ max: 5 });', errors: [{ messageId: 'pool' }] },
    { code: 'export const pool = new pg.Pool();', errors: [{ messageId: 'pool' }] },
    { code: 'const pools = { main: openPool() };', errors: [{ messageId: 'pool' }] },
    { code: 'const pool = serverState(() => new Pool());', errors: [{ messageId: 'pool' }] },
  ],
});

tester.run('core/no-kept-promise', noKeptPromiseRule, {
  valid: [
    'const answers = new Map<string, { value: string; until: number }>();',
    'const loaders = new Map<string, () => Promise<string>>();',
    'let read: ((key: string) => Promise<string>) | null = null;',
    'const checker = () => { const reads = new Map<string, Promise<string>>(); return reads; };',
    'class Models { private readonly loaded = new Map<string, Promise<Model>>(); }',
    'const read = async () => { let first: Promise<string> | undefined; return first; };',
  ],
  invalid: [
    {
      code: 'const reads = new Map<string, Promise<string>>();',
      errors: [{ messageId: 'promise' }],
    },
    {
      code: 'const reads = new Map<string, { until: number; value: Promise<string> }>();',
      errors: [{ messageId: 'promise' }],
    },
    { code: 'let loading: Promise<string> | null = null;', errors: [{ messageId: 'promise' }] },
    {
      code: 'const state: { loading?: Promise<string> } = {};',
      errors: [{ messageId: 'promise' }],
    },
    {
      code: 'class Models { static loaded = new Map<string, Promise<Model>>(); }',
      errors: [{ messageId: 'promise' }],
    },
    {
      code: 'const runs = serverState(() => new Map<string, Promise<Running>>());',
      errors: [{ messageId: 'promise' }],
    },
  ],
});

tester.run('core/no-http-object', noHttpObjectRule, {
  valid: [
    'const handler = httpServerHandler({ port: 3400 });',
    'class Room extends DurableObject { fetch() { return new Response(null); } }',
    'class Server { fetch(request) { return handleAsNodeRequest(1, request); } }',
  ],
  invalid: [
    {
      code: 'class Core extends DurableObject { fetch(request) { return handleAsNodeRequest(1, request); } }',
      errors: [{ messageId: 'object' }],
    },
    {
      code: 'class Core extends DurableObject { handler = httpServerHandler({ port: 1 }); }',
      errors: [{ messageId: 'object' }],
    },
    {
      code: 'const Core = class extends DurableObject { fetch = (r) => node.handleAsNodeRequest(1, r); };',
      errors: [{ messageId: 'object' }],
    },
  ],
});
