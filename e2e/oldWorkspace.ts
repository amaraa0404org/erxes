import { expect, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { unique } from './fixtures';

const run = promisify(execFile);

/** The API's `APP_URLS_RETIRED`, whose hosts reach it here: `http://{subdomain}.old.localhost:<port>`. */
const OLD_URL = process.env.E2E_OLD_URL ?? '';

export interface OldWorkspace {
  orgId: string;
  name: string;
  /** Where it was before all workspaces shared an address. */
  old: string;
  owner: { email: string; password: string };
}

/** A workspace whose owner has a password in it, and no account of their own. */
export const oldWorkspace = async (): Promise<OldWorkspace> => {
  const id = unique();
  const subdomain = `moved-${id}`;
  const name = `Moved ${id}`;
  const owner = { email: `owner-${id}@e2e.test`, password: `Old-${id}-pass-1` };

  const { stdout } = await run(
    'pnpm',
    [
      ['--silent', 'bootstrap', '--subdomain', subdomain, '--name', name],
      ['--email', owner.email, '--password', owner.password, '--full-name', `Saraa ${id}`],
    ].flat(),
    {
      cwd: resolve(import.meta.dirname, '..'),
      // The stack's API role, which has its rights: several at once can't grant them again.
      env: { ...process.env, DATA_ROLE: 'erxes_dev_runtime', DATA_RUNTIME_ROLE: '' },
    },
  );

  const orgId = /^organization (\S+)/m.exec(stdout)?.[1];

  expect(orgId, stdout).toBeTruthy();

  return { orgId: orgId ?? '', name, old: OLD_URL.replace('{subdomain}', subdomain), owner };
};

/** Each workspace has a network of its own: core counts how often one signs in. */
const networkOf = ({ name }: OldWorkspace) =>
  `198.18.${[2, 4].map((from) => Number.parseInt(name.slice(-6).slice(from, from + 2), 16)).join('.')}`;

const post = (
  page: Page,
  workspace: OldWorkspace,
  path: string,
  body: Partial<OldWorkspace['owner']> = {},
) =>
  page.evaluate(
    async ([address, network, json]) => {
      const answer = await fetch(address, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': network },
        body: json,
      });

      return answer.status;
    },
    [`/core/v1${path}`, networkOf(workspace), JSON.stringify(body)] as const,
  );

/** Opens an address of the API's: a page at the old address that doesn't lead on. */
const standAt = (page: Page, { old }: OldWorkspace) =>
  page.goto(`${old}/core/v1/.well-known/jwks.json`);

/** The evening before: signed in at the old address, with what the app kept in the browser there. */
export const eveningAt = async (
  page: Page,
  workspace: OldWorkspace,
  kept: Record<string, unknown> = {},
) => {
  await standAt(page, workspace);
  expect(await post(page, workspace, '/auth/sign-in', workspace.owner)).toBe(200);
  expect(await post(page, workspace, '/auth/onboarded')).toBe(200);

  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values))
      localStorage.setItem(key, JSON.stringify(value));
  }, kept);
};

/** Signs out as a page left open at the old address does. */
export const signOutAt = async (page: Page, workspace: OldWorkspace) => {
  await standAt(page, workspace);
  expect(await post(page, workspace, '/auth/sign-out')).toBe(200);
};
