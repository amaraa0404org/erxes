import type { TPluginReport } from 'erxes-ui';
import { paths } from '~/lib/paths';
import type { LoadedPlugin } from '~/modules/plugins/types';

/** A plugin's report the member may open, and its address. */
export interface OpenableReport {
  plugin: LoadedPlugin;
  report: TPluginReport;
  /** `/reports/<plugin>/<name>`. */
  path: string;
}

/** The reports by plugin name, in the plugins' order. */
export const reportsByPlugin = (reports: OpenableReport[]) => {
  const groups = new Map<string, OpenableReport[]>();

  for (const report of reports) {
    const name = report.plugin.config.name;

    groups.set(name, [...(groups.get(name) ?? []), report]);
  }

  return [...groups];
};

/** Whether the member may open a plugin's report, as its code says or, until that is there, its manifest. */
export const opensPluginReport = (plugins: LoadedPlugin[], can: (action: string) => boolean) =>
  plugins.some(({ config, outline }) =>
    [...config.reports.map(({ permission }) => permission), ...(outline?.reports ?? [])].some(
      (permission) => !permission || can(permission),
    ),
  );

/** The plugins' reports the member may open: those with no permission, or one they hold. */
export const pluginReportsOf = (
  plugins: LoadedPlugin[],
  can: (action: string) => boolean,
): OpenableReport[] =>
  plugins.flatMap((plugin) =>
    plugin.config.reports
      .filter((report) => !report.permission || can(report.permission))
      .map((report) => ({
        plugin,
        report,
        path: `${paths.reports.list}/${plugin.config.name}/${report.name}`,
      })),
  );
