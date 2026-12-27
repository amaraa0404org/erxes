import type { DeliveryProvider } from './transport';

/**
 * Headers that make the provider's events (`events/`) come back with the
 * organisation and the delivery row: SendGrid's unique args, SES's message
 * tags and the configuration set that publishes them. Another SMTP server
 * reports nothing.
 */
export const tagHeaders = (
  provider: DeliveryProvider,
  tag: { orgId: string; deliveryId: string; configurationSet?: string },
): Record<string, string> => {
  if (provider === 'sendgrid') {
    return {
      'X-SMTPAPI': JSON.stringify({
        unique_args: { erxes_org: tag.orgId, erxes_delivery: tag.deliveryId },
      }),
    };
  }

  if (provider !== 'ses') return {};

  return {
    'X-SES-MESSAGE-TAGS': `erxes_org=${tag.orgId}, erxes_delivery=${tag.deliveryId}`,
    ...(tag.configurationSet ? { 'X-SES-CONFIGURATION-SET': tag.configurationSet } : {}),
  };
};
