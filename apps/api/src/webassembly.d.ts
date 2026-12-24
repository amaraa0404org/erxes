/**
 * Node has WebAssembly, but its types come only with TypeScript's browser library, which the
 * API leaves out. This is the part the program sandbox uses.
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

  class Instance {
    constructor(module: Module);
    readonly exports: Record<string, unknown>;
  }
}
