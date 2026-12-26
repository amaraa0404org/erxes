import type { coreContract } from '@erxes/core-contract';
import type { AnySchema, InferSchemaOutput } from '@orpc/contract';

type Contract = typeof coreContract;

type InputSchemaOf<P> = P extends { '~orpc': { inputSchema?: infer S } } ? S : never;

/** Each procedure's input in a group, as its handler gets it (parsed, defaults filled in), by name. */
export type InputsOf<G extends keyof Contract> = {
  [K in keyof Contract[G]]: InferSchemaOutput<Extract<InputSchemaOf<Contract[G][K]>, AnySchema>>;
};
