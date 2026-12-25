import { generateKeyPair, SignJWT } from 'jose';
import { newId } from '@erxes/core-db';
import { sha256 } from '~/lib/crypto';

export interface FakePerson {
  sub: string;
  email: string;
  name?: string;
  /** `email_verified`; true unless said otherwise. */
  verified?: boolean;
}

interface Consent {
  person: FakePerson;
  nonce: string;
  challenge: string;
  redirectUri: string;
}

const CLIENT = { clientId: 'erxes-test', clientSecret: 'fake-client-secret' };

const json = (body: Record<string, string>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** An OpenID Connect provider in memory: Google, as far as core can tell. */
export const fakeOidc = (issuer: string) => {
  const consents = new Map<string, Consent>();
  const keys = generateKeyPair('RS256');

  const token = async (form: URLSearchParams) => {
    const consent = consents.get(form.get('code') ?? '');

    const challenge = Buffer.from(sha256(form.get('code_verifier') ?? ''), 'hex').toString(
      'base64url',
    );

    // A code works once, for the browser and address it was asked for.
    consents.delete(form.get('code') ?? '');

    if (
      !consent ||
      consent.challenge !== challenge ||
      consent.redirectUri !== form.get('redirect_uri')
    ) {
      return json({ error: 'invalid_grant' }, 400);
    }

    const { sub, email, name, verified = true } = consent.person;
    const { privateKey } = await keys;

    const idToken = await new SignJWT({
      email,
      name,
      email_verified: verified,
      nonce: consent.nonce,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(issuer)
      .setAudience(CLIENT.clientId)
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    return json({ access_token: 'unused', token_type: 'bearer', id_token: idToken });
  };

  return {
    options: {
      ...CLIENT,
      issuer,
      fetch: async (url: string, init: { body?: unknown }) =>
        url.endsWith('/.well-known/openid-configuration')
          ? json({
              issuer,
              authorization_endpoint: `${issuer}/authorize`,
              token_endpoint: `${issuer}/token`,
              jwks_uri: `${issuer}/jwks`,
            })
          : token(new URLSearchParams(String(init.body))),
    },
    /** `person` agrees on the page the browser was sent to; the address they come back to. */
    consent: (authorizeUrl: string, person: FakePerson) => {
      const asked = new URL(authorizeUrl).searchParams;
      const code = newId();
      const redirectUri = asked.get('redirect_uri') ?? '';
      const back = new URL(redirectUri);

      consents.set(code, {
        person,
        nonce: asked.get('nonce') ?? '',
        challenge: asked.get('code_challenge') ?? '',
        redirectUri,
      });
      back.searchParams.set('code', code);
      back.searchParams.set('state', asked.get('state') ?? '');

      return back;
    },
  };
};
