import { paths } from '~/lib/paths';
import { appOfPath, type NavApp, SETTINGS_APP } from './apps';

/** The addresses a group of `paths` writes out: its lists and settings, not single records. */
const pagesOf = (group: Record<string, unknown>) =>
  Object.values(group).filter(
    (address): address is string => typeof address === 'string' && !address.includes('?'),
  );

/** Every page of core's that has others under it, the deepest first. */
const PAGES = [
  ...[
    paths.contacts,
    paths.products,
    paths.automations,
    paths.broadcasts,
    paths.reports,
    paths.settings,
  ].flatMap(pagesOf),
  paths.notifications,
].toSorted((one, other) => other.length - one.length);

const listOfObject = (pathname: string) =>
  /^(?<list>\/objects\/[^/]+)\/[^/]+$/.exec(pathname)?.groups?.['list'];

/**
 * The page a level above one in a workspace: a record's list, a setting's start, an app's first
 * page, then home; null on home itself.
 */
export const levelUp = (
  { pathname, search }: { pathname: string; search: string },
  apps: NavApp[],
): string | null => {
  if (pathname === paths.home) return null;

  // One plugin's card, over the whole Marketplace.
  if (pathname === paths.marketplace.root && search) return paths.marketplace.root;

  const list = listOfObject(pathname) ?? PAGES.find((page) => pathname.startsWith(`${page}/`));

  if (list) return list;

  const app = appOfPath([...apps, SETTINGS_APP], pathname);

  return app && pathname !== paths.app(app.path) ? paths.app(app.path) : paths.home;
};
