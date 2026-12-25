import type { Db } from '@erxes/core-db';
import { coreAction } from './catalog';
import type { CallContext } from './context';
import { pluginForAction, runPluginAction } from './plugin';

/**
 * How an action that calls another system is sent, core's or a plugin's, with its declared inputs.
 * `learns`: its answers' keys are remembered for every automation (a plugin's).
 */
export const actionSender = async (tx: Db, type: string) => {
  const action = coreAction(type);

  if (action && 'call' in action)
    return {
      fields: action.fields,
      send: (ctx: CallContext) => action.call(ctx),
      learns: false,
    };

  const plugin = await pluginForAction(tx, type);

  return {
    fields: plugin.manifest.actions?.find((item) => item.type === type)?.fields,
    send: (ctx: CallContext) => runPluginAction(ctx, plugin, type),
    learns: true,
  };
};
