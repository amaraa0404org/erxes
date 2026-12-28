/** What a pattern of `APP_URLS_RETIRED` writes where the workspace's name goes. */
export const SUBDOMAIN = '{subdomain}';

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A name no address has, to parse a pattern as an address. */
const PLACEHOLDER = 'the-name-goes-here';

/** The text before and after the workspace's name in a pattern's host. */
const partsOf = (pattern: string) => {
  const [before = '', after = ''] = new URL(pattern.replace(SUBDOMAIN, PLACEHOLDER)).host.split(
    PLACEHOLDER,
  );

  return { before, after };
};

/** The patterns in the setting as it is written, for the Workers' routes, which parse no others. */
export const patternsIn = (setting = '') => setting.split(/[\s,]+/).filter(Boolean);

/** Whether it is an address with the workspace's name once, in its host. */
export const isPattern = (pattern: string) =>
  pattern.split(SUBDOMAIN).length === 2 &&
  URL.canParse(pattern.replace(SUBDOMAIN, PLACEHOLDER)) &&
  Boolean(partsOf(pattern).after);

/**
 * The workspace's name in the host of an address erxes had before, by the patterns of
 * `APP_URLS_RETIRED`; undefined for any other host. It needs no other setting, so the Worker's
 * route asks it too.
 */
export const subdomainAt = (host: string, patterns: string[]) => {
  const asked = host.toLowerCase();

  const names = patterns.map((pattern) => {
    const { before, after } = partsOf(pattern);

    return asked.startsWith(before) && asked.endsWith(after)
      ? asked.slice(before.length, asked.length - after.length)
      : '';
  });

  return names.find((name) => NAME.test(name));
};
