import { assistantAgent } from '~/modules/assistant/agent';
import { madeAgent } from './madeAgent';
import { registerAgent, registerMadeAgents, registerPluginAgents } from './names';
import { pluginAgent } from './pluginAgent';

/** The agents core runs: the assistant, those admins make and plugins' own. */
export const registerAgents = () => {
  registerAgent(assistantAgent);
  registerMadeAgents(madeAgent);
  registerPluginAgents(pluginAgent);
};
