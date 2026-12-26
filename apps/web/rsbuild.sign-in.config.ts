import { defineConfig } from '@rsbuild/core';
import { base, plugins } from './rsbuild.base';

const { WEB_PORT, SIGN_IN_API_URL } = process.env;

/**
 * The pages of a sign-in server at its own address (docs/personal-accounts.md), which its Worker
 * serves: erxes's sign-in pages without the app. In development the dev server forwards what the
 * server answers itself to apps/api's `src/signIn.ts`.
 */
export default defineConfig({
  ...base,
  plugins: plugins(),
  source: { entry: { index: './src/signIn/main.tsx' } },
  output: { distPath: { root: 'dist-sign-in' } },
  server: {
    port: Number(WEB_PORT) || 3510,
    proxy: Object.fromEntries(
      ['/core', '/apps', '/picture', '/authorize', '/bridge', '/enter', '/home'].map((path) => [
        path,
        { target: SIGN_IN_API_URL || 'http://localhost:3401', xfwd: true },
      ]),
    ),
  },
});
