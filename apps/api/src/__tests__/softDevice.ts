import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs, InferContractRouterOutputs } from '@orpc/contract';
import { generateKeyPairSync, randomToken, sha256, sign as signBytes } from '~/lib/crypto';

type Outputs = InferContractRouterOutputs<typeof coreContract>['personal'];

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

/** What WebAuthn's binary parts are written in (CBOR), as much of it as a passkey needs. */
type Cbor = number | string | Buffer | Map<number | string, Cbor>;

const head = (kind: number, size: number) =>
  size < 24
    ? Buffer.from([(kind << 5) | size])
    : size < 256
      ? Buffer.from([(kind << 5) | 24, size])
      : Buffer.from([(kind << 5) | 25, size >> 8, size & 255]);

const cbor = (value: Cbor): Buffer => {
  if (typeof value === 'number') return value < 0 ? head(1, -1 - value) : head(0, value);

  if (typeof value === 'string') {
    const text = Buffer.from(value);

    return Buffer.concat([head(3, text.length), text]);
  }

  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);

  return Buffer.concat([
    head(5, value.size),
    ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)]),
  ]);
};

const USER_PRESENT = 1;
const USER_VERIFIED = 4;
const NEW_CREDENTIAL = 64;

const text = (bytes: Buffer) => bytes.toString('base64url');

/** What a device can get wrong, or somebody's own program can lie about. */
interface Lies {
  /** The page it says it was asked from. */
  origin?: string;
  /** The host it signs for. */
  host?: string;
  /** False: nobody's finger, face or PIN was asked for. */
  verified?: boolean;
  /** Another passkey's name. */
  id?: string;
}

/** A person's device: makes passkeys for the pages at `origin` and answers with the last one. */
export const softDevice = (origin: string) => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x = '', y = '' } = publicKey.export({ format: 'jwk' });
  const credentialId = Buffer.from(randomToken(32), 'base64url');
  const count = { signed: 0 };

  const clientData = (type: string, challenge: string, lies: Lies) =>
    Buffer.from(
      JSON.stringify({ type, challenge, origin: lies.origin ?? origin, crossOrigin: false }),
    );

  const facts = (flags: number, lies: Lies) => {
    const counter = Buffer.alloc(4);

    count.signed += 1;
    counter.writeUInt32BE(count.signed);

    return Buffer.concat([
      Buffer.from(sha256(lies.host ?? new URL(origin).hostname, 'hex'), 'hex'),
      Buffer.from([flags | USER_PRESENT | (lies.verified === false ? 0 : USER_VERIFIED)]),
      counter,
    ]);
  };

  const named = (id = text(credentialId)) => ({
    id,
    rawId: id,
    type: 'public-key' as const,
  });

  /** A new passkey, for `addPasskey`. */
  const make = (
    { challenge, options }: Outputs['passkeySetup'],
    name = 'Laptop',
    lies: Lies = {},
  ): Inputs['addPasskey'] => {
    const key = new Map<number, Cbor>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(x, 'base64url')],
      [-3, Buffer.from(y, 'base64url')],
    ]);

    const authData = Buffer.concat([
      facts(NEW_CREDENTIAL, lies),
      Buffer.alloc(16),
      Buffer.from([0, credentialId.length]),
      credentialId,
      cbor(key),
    ]);

    const attestation = new Map<string, Cbor>([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authData],
    ]);

    return {
      challenge,
      name,
      answer: {
        ...named(),
        response: {
          clientDataJSON: text(clientData('webauthn.create', options.challenge, lies)),
          attestationObject: text(cbor(attestation)),
          transports: ['internal', 'made-up'],
        },
      },
    };
  };

  /** The answer to a question, for `signInWithPasskey` and `confirmWithPasskey`. */
  const answer = (
    { challenge, options }: Outputs['passkeyStart'],
    lies: Lies = {},
  ): Inputs['signInWithPasskey'] => {
    const authenticatorData = facts(0, lies);
    const asked = clientData('webauthn.get', options.challenge, lies);

    const signature = signBytes(
      'sha256',
      Buffer.concat([authenticatorData, Buffer.from(sha256(asked, 'hex'), 'hex')]),
      privateKey,
    );

    return {
      challenge,
      answer: {
        ...named(lies.id),
        response: {
          clientDataJSON: text(asked),
          authenticatorData: text(authenticatorData),
          signature: text(signature),
        },
      },
    };
  };

  return { id: text(credentialId), make, answer };
};
