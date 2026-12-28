/** Names that never belong to anybody (RFC 2606, RFC 6761), and every name under them. */
const NOBODYS = [
  'example',
  'test',
  'invalid',
  'localhost',
  'example.com',
  'example.net',
  'example.org',
];

/** Whether no mailbox can exist at the address: made-up people have such ones. */
export const hasNoMailbox = (address: string) => {
  const domain = address
    .slice(address.lastIndexOf('@') + 1)
    .toLowerCase()
    .replace(/\.$/, '');

  return NOBODYS.some((name) => domain === name || domain.endsWith(`.${name}`));
};

/** What the delivery log keeps as the reason (`email-deliveries.reason` in web). */
export const NO_MAILBOX = 'no_mailbox';

/** In place of asking a mail server for such an address. */
export class NoMailbox extends Error {
  constructor(address: string) {
    super(`No mailbox can exist at ${address}`);
  }
}
