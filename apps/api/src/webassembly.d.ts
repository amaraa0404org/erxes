/**
 * Node has WebAssembly, but its types come only with TypeScript's browser library, which the
 * API leaves out. This is the part the workers use.
 */
declare namespace WebAssembly {
  class Memory {
    constructor(descriptor: { initial: number; maximum?: number });
    readonly buffer: ArrayBuffer;
  }

  /** Compiled code: a Worker gets it by importing the file. */
  class Module {
    private readonly compiled: true;
  }

  type Imports = Record<string, Record<string, unknown>>;

  class Instance {
    constructor(module: Module, imports?: Imports);
    readonly exports: Record<string, unknown>;
  }

  const compile: (code: Uint8Array) => Promise<Module>;
}
