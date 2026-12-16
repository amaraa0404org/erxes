import type { AutomationDefinition } from '@erxes/core-contract';
import type { Db } from '@erxes/core-db';
import { keyedOf } from '~/modules/integrations/registry';
import { personalAmong } from '~/modules/integrations/scopes';
import { coreAction } from './actions/catalog';
import { eachStep } from './cursor';

/** The connections a definition names, each with where it names it. */
const namedConnections = (definition: AutomationDefinition) => {
  const named: { id: string; where: string }[] = [];
  const { trigger } = definition;

  if (trigger.kind === 'app') named.push({ id: trigger.connectionId, where: 'The trigger' });

  eachStep(definition.steps, (step) => {
    if (step.type === 'decide' && step.connection)
      named.push({ id: step.connection, where: `Step ${step.id}` });

    if (step.type !== 'action') return;

    for (const field of coreAction(step.action)?.fields ?? []) {
      const value = step.input[field.key];

      if (field.type === 'connection' && typeof value === 'string' && value)
        named.push({ id: value, where: `Step ${step.id}` });
    }
  });

  return named;
};

/**
 * CORE_MULTI_ORG: the trigger and steps that name a member's personal connection. The
 * organisation's automation never runs on it, so each asks for the organisation's own.
 */
export const personalConnectionProblems = async (client: Db, definition: AutomationDefinition) => {
  const named = namedConnections(definition);

  const personal = await personalAmong(
    client,
    named.map((item) => item.id),
  );

  return named.flatMap(({ id, where }) => {
    const key = personal.get(id);

    if (!key) return [];

    const { name } = keyedOf(key);

    return [
      `${where} uses a member's personal ${name} connection: connect ${name} for the organisation in Settings › Integrations and pick that connection`,
    ];
  });
};
