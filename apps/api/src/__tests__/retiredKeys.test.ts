import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { isHookSignature as isAutomationHook } from '~/modules/automations/hooks';
import {
  isRecipientSignature,
  isTargetSignature,
  recipientPaths,
} from '~/modules/broadcasts/links';
import { readGrant, signedLinks } from '~/modules/files/grants';
import { isHookSignature } from '~/modules/integrations/subscriptionSync';
import { callbackSignature, isCallbackSignature } from '~/modules/payments/invoiceState';

/** Addresses signed before a key was replaced: in emails, at payment providers, in open pages. */
describe('what a replaced key signed', () => {
  const { auth } = config;
  const today = { ...auth };

  afterEach(() => {
    Object.assign(auth, today);
  });

  /** Replaces the keys, and says whether the old ones are still set as retired. */
  const replaceKeys = ({ retired }: { retired: boolean }) =>
    Object.assign(auth, {
      encryptionKey: 'a-new-encryption-key-that-is-long-enough',
      jwtSecret: 'a-new-secret-that-is-long-enough-too-1',
      retiredEncryptionKeys: retired ? [today.encryptionKey] : [],
      retiredJwtSecrets: retired ? [today.jwtSecret] : [],
    });

  it('opens while the key is retired, and no longer once it is gone', async () => {
    const target = 'https://shop.example/a';
    const paths = recipientPaths('recipient1');
    const recipient = paths.unsubscribe.split('/').at(-2) ?? '';
    const click = new URL(paths.click(target), 'http://x').searchParams.get('s') ?? '';
    const invoice = callbackSignature('invoice1');

    const { url } = await signedLinks.uploadTarget('Org1/2026/12/File1', {
      size: 3,
      contentType: 'text/plain',
      expiresIn: 60,
    });

    const grant = url.split('/').at(-1) ?? '';

    const opens = () => [
      isRecipientSignature('recipient1', recipient),
      isTargetSignature('recipient1', target, click),
      isCallbackSignature('invoice1', invoice),
      readGrant(grant) !== null,
    ];

    expect(opens()).toEqual([true, true, true, true]);

    replaceKeys({ retired: true });
    expect(opens()).toEqual([true, true, true, true]);
    // New ones are signed with today's.
    expect(callbackSignature('invoice1')).not.toBe(invoice);
    // And an old one still opens only what it was made for.
    expect(isCallbackSignature('invoice2', invoice)).toBe(false);
    expect(isTargetSignature('recipient1', 'https://evil.example', click)).toBe(false);
    expect(isAutomationHook('invoice1', invoice)).toBe(false);
    expect(isHookSignature('invoice1', invoice)).toBe(false);

    replaceKeys({ retired: false });
    expect(opens()).toEqual([false, false, false, false]);
  });
});
