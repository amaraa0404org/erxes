import type { PluginOutline } from '@erxes/core-contract';
import type { Page } from '@playwright/test';
import { pretendAnswer } from './pretendAnswer';

interface InstalledPlugin {
  config: { name: string; path: string; onboarding?: unknown };
  icon: string;
  outline?: PluginOutline;
}

const registered = ({ config: { name }, outline }: InstalledPlugin) => ({
  name,
  manifest: {
    title: name,
    version: '1.0.0',
    ui: { remote: `${name}_ui`, entry: `https://plugins.e2e.test/${name}_ui.js`, outline },
  },
  installation: {
    status: 'active',
    statusReason: null,
    grantedScopes: [],
    installedAt: '2026-11-01T00:00:00.000Z',
  },
  requestedScopes: [],
  needsApproval: false,
});

const remoteEntry = ({ config, icon }: InstalledPlugin) => `
  globalThis.${config.name}_ui = {
    init(scope) {
      this.shared = scope;
    },
    async get() {
      const react = (await Object.values(this.shared.react)[0].get())();
      const icon = ({ className }) =>
        react.createElement(
          'svg',
          { className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
          react.createElement('path', { d: '${icon}' }),
        );
      return () => ({ CONFIG: { ...${JSON.stringify(config)}, icon } });
    },
  };
`;

export const showInstalled = async (page: Page, plugins: InstalledPlugin[]) => {
  await pretendAnswer(page, 'plugins', () => ({ data: plugins.map(registered) }));

  for (const plugin of plugins) {
    await page.route(`https://plugins.e2e.test/${plugin.config.name}_ui.js`, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: remoteEntry(plugin) }),
    );
  }
};
