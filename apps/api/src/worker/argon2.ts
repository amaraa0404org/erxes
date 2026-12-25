import Argon2, { Argon2Type } from '@phi-ag/argon2';
import type { Argon2id } from '~/lib/platform';
import compiled from '../../node_modules/@phi-ag/argon2/dist/argon2.wasm';

/** Workers' `node:crypto` has no argon2. Each hash gets its own 19 MiB, given back after it. */
export const argon2id: Argon2id = (password, salt, cost, tagLength) =>
  new Argon2(new WebAssembly.Instance(compiled)).hash(password, {
    type: Argon2Type.Argon2id,
    salt,
    memoryCost: cost.memory,
    timeCost: cost.passes,
    parallelism: cost.parallelism,
    hashLength: tagLength,
  }).hash;
