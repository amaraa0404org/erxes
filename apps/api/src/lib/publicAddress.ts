import { lookup as dnsLookupAll } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { config } from '~/config';

/**
 * Anything but a public unicast address: private, loopback, link-local,
 * metadata, multicast, reserved, and IPv6 forms that carry an IPv4 address
 * (NAT64, 6to4, Teredo). IPv4-mapped IPv6 is judged as its IPv4 address.
 */
export const isPrivateAddress = (address: string) =>
  !ipaddr.isValid(address) || ipaddr.process(address).range() !== 'unicast';

export class OutboundError extends Error {}

/**
 * The address to connect to for a host members type in, for services that
 * aren't HTTP (an SMTP server): refused when it is, or resolves to, a private
 * one. Connect to what it returns, so DNS can't change it in between.
 */
export const publicAddressOf = async (host: string) => {
  const addresses = isIP(host) ? [{ address: host }] : await dnsLookupAll(host, { all: true });
  const [first] = addresses;

  if (!config.outbound.allowPrivate && addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new OutboundError(`${host} is a private address`);
  }

  if (!first) throw new OutboundError(`${host} has no address`);

  return first.address;
};
