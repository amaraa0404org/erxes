import { pluginPlan, subscriptionInfo } from '~/modules/plans/plans.service';
import { unscoped } from '~/orpc';

// Unscoped: the first answer may wait on the plan source, which no transaction should.
export const saasRouter = {
  plan: unscoped.saas.plan.handler(() => subscriptionInfo()),
  pluginPlan: unscoped.saas.pluginPlan.handler(() => pluginPlan()),
};
