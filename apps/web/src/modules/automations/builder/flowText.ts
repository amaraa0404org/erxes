import type {
  ActionField,
  ActionInfo,
  AutomationStep,
  DecisionProvider,
} from '@erxes/core-contract';
import { pathShare } from './flowModel';
import { countOf, say } from './say';
import { readableTemplate } from './templateText';
import { describeConditions } from './triggerText';
import type { FieldInfo } from './useAutomationFields';
import { truncate, valueText } from './valueText';

export const DECISION_PROVIDERS: Record<DecisionProvider, string> = {
  typesafe: 'TypeSafe',
  openai: 'OpenAI',
};

/** Words for the cards on the canvas. */

const UNITS = {
  minutes: 'minute',
  hours: 'hour',
  days: 'day',
  weeks: 'week',
} as const;

type DescribeContext = {
  actions: ActionInfo[];
  events: { type: string; label: string }[];
  fields: FieldInfo[];
  /** Lead stages, to name the one a step moves to. */
  stages?: { id: string; name: string }[];
  automations?: { id: string; name: string }[];
  firstValue?: string;
};

/** A chosen value by its name: an option's label, a stage's or an automation's name. */
const namedValue = (field: ActionField, value: unknown, context: DescribeContext) => {
  switch (field.type) {
    case 'select':
      return field.options?.find((option) => option.value === value)?.label;
    case 'data_field':
      return context.fields.find((item) => item.path === `subject.data.${String(value)}`)?.label;
    case 'lead_stage':
      return context.stages?.find((stage) => stage.id === value)?.name;
    case 'automation':
      return context.automations?.find((automation) => automation.id === value)?.name;
    default:
      return undefined;
  }
};

/** An action's first two filled inputs: "Stage: Won · Tags: 2 tags". */
const actionDetail = (
  step: Extract<AutomationStep, { type: 'action' }>,
  action: ActionInfo | undefined,
  context: DescribeContext,
) => {
  const shown = (action?.fields ?? []).flatMap((field) => {
    const value = step.input[field.key];

    if (field.type === 'members' || field.type === 'tags') {
      return Array.isArray(value) && value.length
        ? [countOf(value.length, field.type === 'members' ? 'member' : 'tag')]
        : [];
    }

    // Saved by id; its name lives in the plugin.
    if (field.type === 'plugin_record') return [];

    const named = namedValue(field, value, context);

    const text = named ?? (field.type === 'automation' ? '' : valueText(value, context.fields));

    return text ? [`${field.label.split(' (')[0]}: ${text}`] : [];
  });

  return shown.length ? truncate(shown.slice(0, 2).join(' · ')) : null;
};

const delayLength = (
  step: Extract<AutomationStep, { type: 'delay' }>,
  context: DescribeContext,
): string => {
  if (step.until === undefined) return countOf(step.amount ?? 1, UNITS[step.unit ?? 'minutes']);

  const date =
    readableTemplate(step.until, context.fields).replaceAll(/[[\]]/g, '') ||
    say('a-date', 'a date');

  return say('until', 'Until {{date}}', { date });
};

/** The steps that send a run down one of several paths. */
const describeFork = (
  step: Extract<AutomationStep, { type: 'branch' | 'switch' | 'split' | 'decide' }>,
  context: DescribeContext,
): { title: string; detail: string | null } => {
  switch (step.type) {
    case 'branch': {
      const rule = describeConditions(step.conditions, context.fields, context.firstValue);

      return {
        title:
          step.label ||
          (rule ? say('if', 'If {{rule}}', { rule }) : say('no-condition', 'No condition yet')),
        detail: step.label ? rule : null,
      };
    }

    case 'switch':
      return {
        title:
          step.label ||
          step.cases
            .map(
              (item, index) => item.label || say('case', 'Case {{number}}', { number: index + 1 }),
            )
            .join(' / '),
        detail: say(
          'cases',
          `{{count}} ${step.cases.length === 1 ? 'case' : 'cases'}, then otherwise`,
          { count: step.cases.length },
        ),
      };
    case 'split':
      return {
        title:
          step.label ||
          step.paths
            .map(
              (path, index) =>
                `${path.label || String.fromCharCode(65 + index)} ${pathShare(step.paths, index)}%`,
            )
            .join(' · '),
        detail: say('one-path', 'Each run takes one path'),
      };
    case 'decide': {
      const question = readableTemplate(step.question, context.fields).trim();

      const paths = step.paths
        .map((path, index) => path.label || say('path', 'Path {{number}}', { number: index + 1 }))
        .join(' / ');

      return {
        title:
          step.label || (question ? truncate(question) : say('no-question', 'No question yet')),
        detail: `${DECISION_PROVIDERS[step.provider]} · ${paths}`,
      };
    }
  }
};

/** The card's title and one line about what it does. */
export const describeStep = (
  step: AutomationStep,
  context: DescribeContext,
): { title: string; detail: string | null } => {
  switch (step.type) {
    case 'action': {
      const action = context.actions.find((item) => item.type === step.action);

      return {
        title: step.label || action?.label || step.action,
        detail: actionDetail(step, action, context),
      };
    }

    case 'delay': {
      const length = delayLength(step, context);

      return { title: step.label || length, detail: step.label ? length : null };
    }

    case 'wait_for': {
      const label = context.events.find((item) => item.type === step.event)?.label ?? step.event;

      return {
        title: step.label || label,
        detail: say('at-most', 'At most {{length}}', {
          length: countOf(step.amount, UNITS[step.unit]),
        }),
      };
    }

    case 'branch':
    case 'switch':
    case 'split':
    case 'decide':
      return describeFork(step, context);
    case 'ai': {
      const goal = readableTemplate(step.goal, context.fields).trim();
      const employee = say('ai-employee', 'AI employee');

      return { title: step.label || (goal ? truncate(goal) : employee), detail: employee };
    }

    default:
      return { title: step.label || say('run-ends', 'The run ends here'), detail: null };
  }
};
