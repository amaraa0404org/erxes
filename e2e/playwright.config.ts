import { defineConfig, devices } from '@playwright/test';
import { MODEL_PORT } from './assistantModel';
import { OWNER_STATE } from './fixtures';

// The stack under test: CI's deploy/docker-compose.yml on :8080, or `pnpm dev` on :3500.
const { CI, E2E_BASE_URL, E2E_MULTI_ORG } = process.env;

/**
 * Specs that change a setting every run shares (eBarimt, who owns the organisation) run in
 * the light project only and check the dark theme themselves (`expectAccessibleInBothThemes`):
 * two runs at once would undo each other's settings.
 */
const ORG_WIDE = ['ebarimt.spec.ts', 'onboarding.spec.ts'];

/**
 * People's own accounts, and workspaces that had an address each, which only a server many
 * organisations share has: run alone, with E2E_MULTI_ORG=true and
 * E2E_OLD_URL='http://{subdomain}.old.localhost:<the API's port>', against `CORE_MULTI_ORG=true
 * CORE_ACCOUNT_REGISTRATION=true APP_URLS_RETIRED=<the same> vp run dev:stack up`.
 */
const PEOPLE = ['passkeys.spec.ts', 'deleteWorkspace.spec.ts', 'oldAddress.spec.ts'];

/**
 * Daily flows in Chromium against a running stack on a fresh database. The setup
 * project creates the organisation through the API; every spec reuses its owner session.
 * Each flow runs in the light and the dark theme, so axe checks contrast in both.
 */
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  webServer: {
    command: 'pnpm exec tsx modelServer.ts',
    port: MODEL_PORT,
    reuseExistingServer: !CI,
  },
  fullyParallel: true,
  forbidOnly: Boolean(CI),
  workers: CI ? 4 : 2,
  // Passing flows take up to 30 seconds on CI's runners, four at a time.
  timeout: CI ? 60_000 : 30_000,
  // There a page needs up to 6 seconds to draw after a full load.
  expect: { timeout: CI ? 15_000 : 5_000 },
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: E2E_BASE_URL ?? 'http://localhost:3500',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: E2E_MULTI_ORG ? 'person.setup.ts' : 'owner.setup.ts' },
    ...(E2E_MULTI_ORG
      ? [
          {
            name: 'people',
            dependencies: ['setup'],
            testMatch: PEOPLE,
            use: { ...devices['Desktop Chrome'], storageState: OWNER_STATE },
          },
        ]
      : (['light', 'dark'] as const).map((colorScheme) => ({
          name: colorScheme,
          dependencies: ['setup'],
          testIgnore: [...PEOPLE, ...(colorScheme === 'dark' ? ORG_WIDE : [])],
          use: { ...devices['Desktop Chrome'], colorScheme, storageState: OWNER_STATE },
        }))),
  ],
});
