/// <reference types="@rsbuild/core/types" />

interface ImportMetaEnv {
  /**
   * Plugin UIs to load, comma-separated `<remote>@<remoteEntry url>`, e.g.
   * `hr_ui@http://localhost:3025/remoteEntry.js`. Replaced by the plugin
   * registry API in a later slice.
   */
  readonly PUBLIC_PLUGINS?: string;
  /**
   * billing-ui's Module Federation manifest, for Settings › Plan & billing, e.g.
   * `http://127.0.0.1:3561/mf-manifest.json`. Unset, the page shows the read-only plan.
   */
  readonly PUBLIC_BILLING_UI_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
