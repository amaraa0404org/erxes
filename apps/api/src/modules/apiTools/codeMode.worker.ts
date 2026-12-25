import variant from '@jitl/quickjs-wasmfile-release-sync';
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSRuntime,
} from 'quickjs-emscripten-core';
import { z } from 'zod';
import { type Port, serveThread, type WorkerProgram } from '../../compute/port.ts';
import type { FromProgram } from './codeMode';

const ProgramJob = z.object({
  code: z.string(),
  prelude: z.string(),
  hosts: z.array(z.string()),
  memoryBytes: z.int().min(1),
  stackBytes: z.int().min(1),
  outputChars: z.int().min(1),
});

export type ProgramJob = z.infer<typeof ProgramJob>;

const HostAnswer = z.object({
  id: z.int(),
  answer: z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), json: z.string() }),
    z.object({ ok: z.literal(false), message: z.string() }),
  ]),
});

export type HostAnswer = z.infer<typeof HostAnswer>;

const PRELUDE = `
const __logs = [];
globalThis.console = { log: (...items) => { if (__logs.length < 20) __logs.push(items.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(' ').slice(0, 500)); } };
`;

const wrap = (code: string) =>
  `(async () => {\n${code}\n})().then((value) => JSON.stringify({ value: value === undefined ? null : value, logs: __logs }))`;

const messageOf = (vm: QuickJSContext, error: QuickJSHandle) => {
  if (vm.typeof(error) !== 'object') return vm.getString(error);

  const handle = vm.getProp(error, 'message');
  const message = vm.typeof(handle) === 'string' ? vm.getString(handle) : 'The program failed';

  handle.dispose();

  return message;
};

const failureOf = (vm: QuickJSContext, error: QuickJSHandle, full: boolean): FromProgram => {
  // With no memory left QuickJS cannot make the error it throws, and throws null.
  const message = full && vm.sameValue(error, vm.null) ? 'out of memory' : messageOf(vm, error);

  error.dispose();

  if (/out of memory/i.test(message)) return { type: 'out-of-memory' };

  return {
    type: 'done',
    result: { ok: false, code: 'PROGRAM_ERROR', message: message.slice(0, 1000) },
  };
};

const outputOf = (json: string, outputChars: number): FromProgram => {
  const parsed: unknown = JSON.parse(json);

  const value =
    typeof parsed === 'object' && parsed !== null && 'value' in parsed ? parsed.value : null;

  const logs = typeof parsed === 'object' && parsed !== null && 'logs' in parsed ? parsed.logs : [];
  const extra = Array.isArray(logs) && logs.length ? { logs: logs.map(String) } : {};
  const text = JSON.stringify(value);

  return {
    type: 'done',
    result:
      text.length > outputChars
        ? {
            ok: true,
            truncated: true,
            result: text.slice(0, outputChars),
            note: 'The result was truncated. Return less: aggregate, filter or pick fields.',
            ...extra,
          }
        : { ok: true, result: value, ...extra },
  };
};

/** The calls to its hosts the program waits for, by id. */
interface Calls {
  made: number;
  pending: Map<number, QuickJSDeferredPromise>;
}

const exposeHost = (vm: QuickJSContext, name: string, calls: Calls, port: Port) => {
  const fn = vm.newFunction(`__host_${name}`, (...handles) => {
    const deferred = vm.newPromise();

    calls.made += 1;
    calls.pending.set(calls.made, deferred);
    port.send({
      type: 'call',
      id: calls.made,
      name,
      args: handles.map((handle) => vm.getString(handle)),
    } satisfies FromProgram);

    return deferred.handle;
  });

  vm.setProp(vm.global, `__host_${name}`, fn);
  fn.dispose();
};

const deliver = (runtime: QuickJSRuntime, vm: QuickJSContext, calls: Calls, message: unknown) => {
  const { id, answer } = HostAnswer.parse(message);
  const deferred = calls.pending.get(id);

  if (!deferred) return;

  calls.pending.delete(id);

  const handle = answer.ok ? vm.newString(answer.json) : vm.newError(answer.message);

  if (answer.ok) deferred.resolve(handle);
  else deferred.reject(handle);

  handle.dispose();
  runtime.executePendingJobs();
};

const WASM_PAGE_BYTES = 65_536;

/** What this build of QuickJS starts with. */
const SANDBOX_START_BYTES = 16 * 1024 * 1024;

/** What the interpreter and its allocator take beside the program's own values. */
const SANDBOX_OWN_BYTES = 8 * 1024 * 1024;

/** The sandbox grows in steps, so it is full this close to its maximum. */
const FULL_WITHIN_BYTES = 4 * 1024 * 1024;

/**
 * The sandbox's whole memory, which cannot grow past the program's limit. QuickJS's limit
 * refuses one large allocation; this one holds however a program allocates.
 */
const sandboxMemory = (memoryBytes: number) => {
  const maximum = Math.ceil(
    Math.max(SANDBOX_START_BYTES, memoryBytes + SANDBOX_OWN_BYTES) / WASM_PAGE_BYTES,
  );

  const memory = new WebAssembly.Memory({
    initial: SANDBOX_START_BYTES / WASM_PAGE_BYTES,
    maximum,
  });

  const isFull = () => memory.buffer.byteLength + FULL_WITHIN_BYTES > maximum * WASM_PAGE_BYTES;

  return { memory, isFull };
};

/** Waits for the program's promise and reads what it gave. */
const settled = async (
  runtime: QuickJSRuntime,
  vm: QuickJSContext,
  promise: QuickJSHandle,
  { isFull, outputChars }: { isFull: () => boolean; outputChars: number },
): Promise<FromProgram> => {
  const resolved = vm.resolvePromise(promise);

  runtime.executePendingJobs();

  const outcome = await resolved;

  promise.dispose();

  if (outcome.error) return failureOf(vm, outcome.error, isFull());

  const json = vm.getString(outcome.value);

  outcome.value.dispose();

  return outputOf(json, outputChars);
};

/**
 * How often QuickJS may ask whether to go on: about 7 s of an empty loop. Core ends a program that
 * runs too long, but in a Worker that waits until the program pauses, and no clock moves
 * meanwhile. This ends most endless loops; Cloudflare's CPU limit ends the rest.
 */
const MAX_POLLS = 200_000;

const RAN_TOO_LONG: FromProgram = {
  type: 'done',
  result: { ok: false, code: 'TIMEOUT', message: 'The program ran too long' },
};

/** Ends a program that polls too often; what it was doing never settles, so `overrun` answers. */
const limitPolls = (runtime: QuickJSRuntime) =>
  new Promise<FromProgram>((resolve) => {
    let polls = 0;

    runtime.setInterruptHandler(() => {
      polls += 1;

      if (polls <= MAX_POLLS) return false;

      resolve(RAN_TOO_LONG);

      return true;
    });
  });

const run = async (
  job: ProgramJob,
  port: Port,
  wasmModule?: WebAssembly.Module,
): Promise<FromProgram> => {
  const { memory, isFull } = sandboxMemory(job.memoryBytes);
  const sandbox = newVariant(variant, { wasmMemory: memory, wasmModule });
  const runtime = (await newQuickJSWASMModuleFromVariant(sandbox)).newRuntime();

  runtime.setMemoryLimit(job.memoryBytes);
  runtime.setMaxStackSize(job.stackBytes);

  const vm = runtime.newContext();

  // In a thread, core can end the program at any time.
  const overrun = wasmModule ? limitPolls(runtime) : null;
  const calls: Calls = { made: 0, pending: new Map() };

  port.onReply((message) => deliver(runtime, vm, calls, message));

  for (const name of job.hosts) exposeHost(vm, name, calls, port);

  vm.unwrapResult(vm.evalCode(`${PRELUDE}\n${job.prelude}`, 'prelude.js')).dispose();

  const started = vm.evalCode(wrap(job.code), 'program.js');

  if (started.error) return failureOf(vm, started.error, isFull());

  const result = settled(runtime, vm, started.value, { isFull, outputChars: job.outputChars });

  return overrun ? Promise.race([overrun, result]) : result;
};

/**
 * Runs a member's program in its sandbox. Node reads QuickJS's code from its file; a Worker may
 * compile none, and passes it compiled.
 */
export const sandboxed =
  (wasmModule?: WebAssembly.Module): WorkerProgram =>
  async (port) =>
    port.send(await run(ProgramJob.parse(port.data), port, wasmModule));

serveThread(sandboxed());
