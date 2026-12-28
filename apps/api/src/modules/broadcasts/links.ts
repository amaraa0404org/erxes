import { coreSigner } from '~/lib/coreKey';

/**
 * A recipient's own addresses: unsubscribe, the open pixel and tracked links.
 * Each carries the recipient's id and a signature over it, so nobody can
 * unsubscribe or count an open for a recipient they weren't sent; a tracked
 * link also signs its target, so the address can't redirect anywhere else.
 */
const { sign, isSigned } = coreSigner('erxes-broadcast-links-v1');

const recipient = (recipientId: string) => `r:${recipientId}`;

export const isRecipientSignature = (recipientId: string, signature: string) =>
  isSigned(recipient(recipientId), signature);

const linkTarget = (recipientId: string, target: string) => `t:${recipientId}:${target}`;

export const isTargetSignature = (recipientId: string, target: string, signature: string) =>
  isSigned(linkTarget(recipientId, target), signature);

/** The paths under `APP_URL` (the API answers `/core/v1` on the same origin). */
export const recipientPaths = (recipientId: string) => {
  const base = `/core/v1/b/${recipientId}/${sign(recipient(recipientId))}`;

  return {
    unsubscribe: `${base}/unsubscribe`,
    open: `${base}/open.gif`,
    click: (target: string) =>
      `${base}/click?u=${encodeURIComponent(target)}&s=${sign(linkTarget(recipientId, target))}`,
  };
};
