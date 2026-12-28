import type { KnipConfig } from 'knip';

// Unused files, exports and dependencies fail `vp run check`.
const config: KnipConfig = {
  workspaces: {
    '.': {
      // tools/*.ts are scripts the vp tasks in vite.config.ts run with node; tools/mutation/*.ts
      // are what .github/workflows/mutation.yml runs and loads into Stryker.
      entry: ['tools/*.ts', 'tools/mutation/*.ts'],
      project: ['tools/**/*.ts', 'e2e/**/*.ts'],
      // The daily flows in Chromium (pnpm e2e); the config names the specs and the setup file.
      playwright: {
        config: ['e2e/playwright.config.ts'],
        entry: ['e2e/*.spec.ts', 'e2e/*.setup.ts'],
      },
      // The check task runs these: oxlint calls tsrs-lint through OXLINT_TSGOLINT_PATH, jscpd
      // reads .jscpd.json and react-doctor reads doctor.config.jsonc.
      ignoreDependencies: ['tsrs', 'jscpd', 'react-doctor'],
      // mutation.yml installs Stryker on the runner, for core and every plugin alike.
      ignoreBinaries: ['stryker'],
    },
    // Entries from package.json (main, exports), rsbuild.config.ts and tsdown.config.ts count too.
    'apps/api': {
      // knip reads wrangler.jsonc, but not wrangler.compute.jsonc, wrangler.sign-in.jsonc, wrangler.discord.jsonc, wrangler.doorbell.jsonc, wrangler.live.jsonc or worker.test.ts's settings.
      // `__tests__/extensions` are what an ERXES_EXTENSIONS setting names: core loads them by path.
      entry: [
        'scripts/*.ts',
        'src/**/*.test.ts',
        'src/__tests__/extensions/*.ts',
        'src/compute/worker.ts',
        'src/signIn.ts',
        'src/worker/signIn/index.ts',
        'src/worker/discord/index.ts',
        'src/worker/doorbell/index.ts',
        'src/worker/live/index.ts',
        'src/__tests__/worker.entry.ts',
        'src/__tests__/doorbell.entry.ts',
        'src/__tests__/discord.entry.ts',
        'src/__tests__/live.entry.ts',
        'src/__tests__/workerFront.entry.ts',
        'src/__tests__/signInServer.entry.ts',
      ],
      project: ['src/**/*.ts', 'scripts/**/*.ts'],
    },
    'apps/web': {
      // The opt-in perf scripts, run by hand with `pnpm perf` and `pnpm perf:seed`.
      entry: ['e2e/perf/*.ts'],
      project: ['src/**/*.{ts,tsx,css}', 'e2e/**/*.ts', 'worker/**/*.ts', 'rsbuild.base.ts'],
    },
    'packages/contract': {
      project: ['src/**/*.ts'],
    },
    'packages/db': {
      project: ['src/**/*.ts'],
    },
    'packages/plugin-sdk': {
      entry: ['src/**/*.test.ts'],
      project: ['src/**/*.ts'],
    },
    'packages/integrations': {
      project: ['src/**/*.ts'],
    },
    'packages/lint': {
      entry: ['src/**/*.test.ts'],
      project: ['src/**/*.ts'],
      // Copied from the HR plugin as a whole, with its vendored ESLint Stylistic rule.
      ignore: ['src/anti-slop/**'],
    },
    // templates/ are the files a new plugin starts from, not this package's code.
    'packages/create-erxes': {
      project: ['src/**/*.ts', 'scripts/**/*.ts'],
      ignore: ['templates/**'],
    },
    // erxes-ui is shared with plugin UIs: every file under
    // src/ is a public entry (package.json `exports`), so their exports count as used.
    'packages/ui': {
      entry: ['src/**/*.{ts,tsx,css}'],
      project: ['src/**/*.{ts,tsx,css}'],
      // The package is @erxes/ui but imports itself as erxes-ui through tsconfig.json
      // `paths`, as its consumers do; tsdown rewrites those to relative.
      ignoreDependencies: ['erxes-ui'],
    },
  },
};

export default config;
