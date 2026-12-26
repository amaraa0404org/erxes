import {
  PASSKEY_ATTACHMENTS,
  PASSKEY_ATTESTATIONS,
  PASSKEY_TRANSPORTS,
  PASSKEY_WISHES,
} from '@erxes/core-db/enums';
import { z } from 'zod';
import { base } from './authBase';
import { Id, isoDate } from './common';
import { ERRORS } from './errors';

const route = base.errors({
  CONFIRM_FIRST: ERRORS.CONFIRM_FIRST,
  SIGN_IN_UNAVAILABLE: ERRORS.SIGN_IN_UNAVAILABLE,
  WRONG_PASSKEY: ERRORS.WRONG_PASSKEY,
});

const ok = z.object({ ok: z.literal(true) });

/** Bytes, as WebAuthn's JSON writes them. */
const Bytes = z
  .string()
  .regex(/^[\w-]*$/)
  .max(20_000);

const Known = z.object({
  id: Bytes,
  type: z.literal('public-key'),
  transports: z.array(z.enum(PASSKEY_TRANSPORTS)).optional(),
});

/** What the browser asks the person's device with: WebAuthn's `PublicKeyCredentialRequestOptionsJSON`. */
const Question = z.object({
  /** Comes back with the device's answer, which works once and for 5 minutes. */
  challenge: z.string(),
  options: z.object({
    challenge: Bytes,
    rpId: z.string().optional(),
    timeout: z.number().optional(),
    allowCredentials: z.array(Known).optional(),
    userVerification: z.enum(PASSKEY_WISHES).optional(),
  }),
});

export type PasskeyQuestion = z.infer<typeof Question>;

/** The same for a new passkey: `PublicKeyCredentialCreationOptionsJSON`. */
const Creation = z.object({
  challenge: z.string(),
  options: z.object({
    challenge: Bytes,
    rp: z.object({ id: z.string().optional(), name: z.string() }),
    user: z.object({ id: Bytes, name: z.string(), displayName: z.string() }),
    pubKeyCredParams: z.array(z.object({ type: z.literal('public-key'), alg: z.number() })),
    timeout: z.number().optional(),
    excludeCredentials: z.array(Known).optional(),
    authenticatorSelection: z
      .object({
        residentKey: z.enum(PASSKEY_WISHES).optional(),
        requireResidentKey: z.boolean().optional(),
        userVerification: z.enum(PASSKEY_WISHES).optional(),
      })
      .optional(),
    attestation: z.enum(PASSKEY_ATTESTATIONS).optional(),
  }),
});

const credential = {
  id: Bytes.min(1),
  rawId: Bytes.min(1),
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(PASSKEY_ATTACHMENTS).optional(),
};

/** What the device signed: `AuthenticationResponseJSON`. */
const Signed = z.object({
  challenge: z.string().max(2000),
  answer: z.object({
    ...credential,
    response: z.object({
      clientDataJSON: Bytes,
      authenticatorData: Bytes,
      signature: Bytes,
      userHandle: Bytes.optional(),
    }),
  }),
});

const PasskeyName = z.string().trim().min(1).max(60);

/** The device's new passkey: `RegistrationResponseJSON`. */
const Made = z.object({
  challenge: z.string().max(2000),
  /** What to call it, when the device doesn't say what it is. */
  name: PasskeyName,
  answer: z.object({
    ...credential,
    response: z.object({
      clientDataJSON: Bytes,
      attestationObject: Bytes,
      transports: z.array(z.string().max(20)).max(10).optional(),
    }),
  }),
});

/** A passkey as its owner sees it. */
export const Passkey = z.object({
  id: Id,
  name: z.string(),
  createdAt: isoDate(),
  /** When it last signed in or confirmed; null for never. */
  lastUsedAt: isoDate().nullable(),
});

export type Passkey = z.infer<typeof Passkey>;

const CONFIRMED = '403 CONFIRM_FIRST when this browser has not confirmed in the last 10 minutes';

const REFUSED =
  "400 WRONG_PASSKEY for one this server doesn't know, or an answer that is not to this question; 401 CHALLENGE_EXPIRED when the question is over or answered already";

/** Passkeys, on a server many workspaces share: signing in and confirming with one, and one's own. */
export const personalPasskeyRoutes = {
  passkeyStart: route
    .route({
      method: 'POST',
      path: '/personal/passkey/start',
      summary: 'Start signing in with a passkey',
      description:
        "A question for whichever passkey the person's browser offers. 403 SIGN_IN_UNAVAILABLE where `auth.setupStatus` says no `passkeys`",
    })
    .output(Question),
  signInWithPasskey: route
    .route({
      method: 'POST',
      path: '/personal/passkey/sign-in',
      summary: 'Sign in with a passkey',
      description: `The device asked for a finger, a face or a PIN, so no second step follows. ${REFUSED}`,
    })
    .input(Signed)
    .output(z.object({ personal: z.literal(true) })),
  passkeyConfirmStart: route
    .route({
      method: 'POST',
      path: '/personal/passkey/confirm/start',
      summary: 'Start confirming with a passkey',
      description: 'A question for one of my own passkeys, for `confirmWithPasskey`',
    })
    .output(Question),
  confirmWithPasskey: route
    .route({
      method: 'POST',
      path: '/personal/passkey/confirm',
      summary: 'Confirm it is me with a passkey',
      description: `As \`confirm\`, with a passkey of this account. ${REFUSED}; 429 after 10 tries in 15 minutes`,
    })
    .input(Signed)
    .output(ok),
  passkeySetup: route
    .route({
      method: 'POST',
      path: '/personal/passkeys/setup',
      summary: 'Start adding a passkey',
      description: `What this browser makes the new passkey with, for \`addPasskey\`. ${CONFIRMED}`,
    })
    .output(Creation),
  addPasskey: route
    .route({
      method: 'POST',
      path: '/personal/passkeys',
      summary: 'Add a passkey',
      description: `The passkey signs in to this account from now on, and the account's address is told. ${CONFIRMED}; ${REFUSED}`,
    })
    .input(Made)
    .output(Passkey),
  renamePasskey: route
    .route({
      method: 'POST',
      path: '/personal/passkeys/rename',
      summary: 'Rename a passkey',
      description: "404 NOT_FOUND when it isn't mine",
    })
    .input(z.object({ id: Id, name: PasskeyName }))
    .output(ok),
  removePasskey: route
    .route({
      method: 'POST',
      path: '/personal/passkeys/remove',
      summary: 'Remove a passkey',
      description: `It signs in no more, and the account's address is told. 404 NOT_FOUND when it isn't mine; ${CONFIRMED}`,
    })
    .input(z.object({ id: Id }))
    .output(ok),
};
