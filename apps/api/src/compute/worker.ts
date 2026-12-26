import { DurableObject } from 'cloudflare:workers';
// By their paths: wrangler doesn't find a .wasm file by the name its package exports it under.
import pdfium from '../../node_modules/@hyzyla/pdfium/dist/pdfium.wasm';
import quickjs from '../../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm';
import jpeg from '../../node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm';
import type { ComputeRunner, TakeMessage } from './bound';
import type { WorkerProgram } from './port';
import type { WorkerName } from './workers';

/**
 * The compute runner as a Worker of its own: it runs what members' programs and files make it run,
 * so it is bound to nothing, has no setting or secret and no address, and calls nobody.
 */
globalThis.fetch = () => Promise.reject(new Error('The compute runner has no network'));

const PROGRAMS: Record<WorkerName, () => Promise<WorkerProgram>> = {
  'codeMode.worker': async () => {
    const { sandboxed } = await import('../modules/apiTools/codeMode.worker');

    return sandboxed(quickjs);
  },
  'documentText.worker': async () =>
    (await import('../modules/assistant/documentText.worker')).program,
  'pdfPages.worker': async () => {
    const { drawing } = await import('../modules/assistant/pdfPages.worker');

    return drawing({ pdfium, jpeg });
  },
  'documents.worker': async () => (await import('../modules/apiTools/documents.worker')).program,
};

/** Runs one job. Core makes a new one for each, so no two jobs share anything it keeps. */
export class Runner extends DurableObject implements ComputeRunner {
  async run(worker: WorkerName, data: unknown, take: TakeMessage) {
    const program = await PROGRAMS[worker]();
    const taken: Promise<void>[] = [];
    const listeners: ((message: unknown) => void)[] = [];

    const pass = async (message: unknown) => {
      const reply = await take(message);

      if (reply !== undefined) listeners.forEach((listener) => listener(reply));
    };

    await program({
      data,
      send: (message) => {
        taken.push(pass(message));
      },
      onReply: (listener) => {
        listeners.push(listener);
      },
    });
    await Promise.all(taken);
  }

  async stop() {
    this.ctx.abort('core stopped the job');
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
