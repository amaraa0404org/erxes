import { z } from 'zod';
import { base } from './authBase';

const Password = z.object({ password: z.string().min(1).max(200) });

/** A person may have no password: the authenticator itself, or a recovery code, proves it is them. */
const FactorProof = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/)
      .optional(),
    recoveryCode: z.string().trim().min(8).max(40).optional(),
  })
  .refine((value) => Boolean(value.code || value.recoveryCode), 'a code or a recovery code');

/** Turning two-factor sign-in on and off, proving who asks with `proof`. */
const factorsFor = <Start extends z.ZodType, Proof extends z.ZodType>(
  group: 'auth' | 'personal',
  start: Start,
  proof: Proof,
) => ({
  twoFactorSetup: base
    .route({
      method: 'POST',
      path: `/${group}/2fa/setup` as const,
      summary: 'Start two-factor setup',
      description:
        'Start turning on two-factor sign-in: a new secret for an authenticator app. A person with a password gives it: 400 WRONG_PASSWORD',
    })
    .input(start)
    .output(z.object({ secret: z.string(), uri: z.string() })),
  twoFactorEnable: base
    .route({
      method: 'POST',
      path: `/${group}/2fa/enable` as const,
      summary: 'Turn on two-factor sign-in',
      description: 'Confirm with a code from the app; returns recovery codes (shown once)',
    })
    .input(
      z.object({
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
      }),
    )
    .output(z.object({ recoveryCodes: z.array(z.string()) })),
  twoFactorDisable: base
    .route({
      method: 'POST',
      path: `/${group}/2fa/disable` as const,
      summary: 'Turn off two-factor sign-in',
      description:
        'Turn two-factor sign-in off: a member proves it with their password, a person with a code',
    })
    .input(proof)
    .output(z.object({ ok: z.literal(true) })),
  twoFactorRecoveryCodes: base
    .route({
      method: 'POST',
      path: `/${group}/2fa/recovery-codes` as const,
      summary: 'New recovery codes',
      description: 'New recovery codes; the old ones stop working. Proved as turning it off is',
    })
    .input(proof)
    .output(z.object({ recoveryCodes: z.array(z.string()) })),
});

export const twoFactorContract = factorsFor('auth', z.object({}), Password);
export const personalTwoFactorContract = factorsFor('personal', Password.partial(), FactorProof);
