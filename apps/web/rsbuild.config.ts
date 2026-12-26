import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import { defineConfig } from '@rsbuild/core';
// Plugin UIs declare the same list with `import: false`, so the host provides every one.
import { SHARED } from 'erxes-ui/federation';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginBundleBudget } from './bundleBudget';
import { base, plugins } from './rsbuild.base';

// Scalar's prebuilt browser build, served as is under /static/scalar (Settings › API reference):
// bundled, its Vue graph would share chunks with ours and move kilobytes into every route.
const scalar = resolve(
  dirname(fileURLToPath(import.meta.resolve('@scalar/api-reference'))),
  'browser',
);

// The dev server's port and API address come from the shell.
const { WEB_PORT, CORE_API_URL } = process.env;

const API_URL = CORE_API_URL || 'http://localhost:3400';

/**
 * The erxes core UI (apps/web). Same-origin with the API: in development
 * the dev server forwards /core (and OAuth discovery under /.well-known) to apps/api; in
 * production a reverse proxy
 * serves both under one address, so the session cookie stays first-party.
 * It is also the Module Federation host for plugin UIs (PUBLIC_PLUGINS).
 */
export default defineConfig({
  ...base,
  plugins: [
    ...plugins(),
    pluginModuleFederation({
      name: 'core',
      // The host exposes nothing and loads remotes at runtime, so there are no
      // federated types to build (the dts plugin also needs TypeScript 5's API).
      dts: false,
      shared: Object.fromEntries(
        SHARED.map((name) => [name, { singleton: true, requiredVersion: false }]),
      ),
    }),
    pluginBundleBudget(),
  ],
  source: {
    entry: { index: './src/main.tsx' },
  },
  output: {
    copy: [
      {
        from: '{standalone.esm.js,chunks/*.js}',
        context: scalar,
        to: 'static/scalar/',
      },
    ],
  },
  dev: {
    // Lazily compiled chunks break Module Federation shared singletons
    // ("factory is undefined" for react), so compile everything up front.
    lazyCompilation: false,
  },
  server: {
    port: Number(WEB_PORT) || 3500,
    // X-Forwarded-Host tells the API the address the browser used, as nginx's Host does.
    proxy: {
      '/core': { target: API_URL, xfwd: true },
      // OAuth discovery for MCP clients, at the root as in production (deploy/nginx.conf.template).
      '/.well-known/oauth-': { target: API_URL, xfwd: true },
    },
  },
});
