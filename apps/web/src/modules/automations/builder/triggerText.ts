import {
  type AutomationTrigger,
  appEventType,
  type ConditionGroup,
  type HookSubject,
} from '@erxes/core-contract';
import { isRule, textOf } from 'erxes-ui';
import { zoneLabel } from '~/lib/timeZones';
import { countOf, say, wordOf } from './say';
import type { FieldInfo } from './useAutomationFields';

/** What a trigger and its conditions say on the canvas and in the list. */

const OPS: Record<string, string> = {
  eq: '{{name}} is {{value}}',
  neq: '{{name}} is not {{value}}',
  gt: '{{name}} > {{value}}',
  gte: '{{name}} ≥ {{value}}',
  lt: '{{name}} < {{value}}',
  lte: '{{name}} ≤ {{value}}',
  contains: '{{name}} contains {{value}}',
  not_contains: "{{name}} doesn't contain {{value}}",
  starts_with: '{{name}} starts with {{value}}',
  in: '{{name}} is one of {{value}}',
  not_in: '{{name}} is none of {{value}}',
  exists: '{{name}} is set',
  not_exists: '{{name}} is empty',
};

const countRules = (group: ConditionGroup): number =>
  group.rules.reduce((sum, rule) => sum + (isRule(rule) ? 1 : countRules(rule)), 0);

type Rule = Extract<ConditionGroup['rules'][number], { path: string }>;

const describeRule = (rule: Rule, fields: FieldInfo[], firstValue?: string) => {
  const field = fields.find((item) => item.path === rule.path);

  // Until the field list loads (or for a hand-typed path): `subject.primaryEmail` → "primary email".
  const name =
    field?.label ??
    rule.path
      .replace(/^(subject|event\.payload)\./, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[._]/g, ' ')
      .toLowerCase();

  // Yes/no fields read as a statement: "Customer updated within the wait" / "… didn't happen".
  if (field?.type === 'boolean' && (rule.op === 'eq' || rule.op === 'neq')) {
    const yes = (rule.value === true || rule.value === 'true') === (rule.op === 'eq');

    return yes ? name : say('no', '{{name}}: no', { name });
  }

  const value =
    firstValue ?? (Array.isArray(rule.value) ? rule.value.join(', ') : textOf(rule.value));

  return say(`op.${rule.op}`, OPS[rule.op] ?? `{{name}} ${rule.op} {{value}}`, { name, value });
};

/** "State is lead", "+2 more". */
export const describeConditions = (
  group: ConditionGroup | undefined,
  fields: FieldInfo[],
  firstValue?: string,
): string | null => {
  if (!group || !group.rules.length) return null;

  const rule = group.rules.find(isRule);
  const total = countRules(group);

  if (!rule) return countOf(total, 'condition');

  const first = describeRule(rule, fields, firstValue);

  if (total === 1) return first;

  return group.match === 'any'
    ? say('or-more', '{{first}} or {{count}} more', { first, count: total - 1 })
    : say('and-more', '{{first}} and {{count}} more', { first, count: total - 1 });
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

type Audience = Extract<AutomationTrigger, { kind: 'manual' }>['audience'];

export const triggerConditions = (trigger: AutomationTrigger): ConditionGroup | undefined => {
  switch (trigger.kind) {
    case 'event':
    case 'webhook':
    case 'app':
      return trigger.conditions;
    case 'schedule':
    case 'manual':
      return trigger.audience?.conditions;
    default:
      return undefined;
  }
};

/** "For each customer where …". */
const audienceText = (
  prefix: 'for' | 'on',
  audience: NonNullable<Audience>,
  fields: FieldInfo[],
  firstValue?: string,
) => {
  const where = describeConditions(audience.conditions, fields, firstValue);

  const each = say(
    `each.${prefix}.${audience.type}`,
    `${prefix === 'for' ? 'For' : 'On'} each ${audience.type}`,
  );

  return where ? say('where', '{{each}} where {{where}}', { each, where }) : each;
};

const HOOK_KEY_WORDS: Record<HookSubject['by'], string> = {
  id: 'ID',
  primaryEmail: 'email',
  primaryPhone: 'phone',
  primaryName: 'name',
};

const scheduleText = (trigger: Extract<AutomationTrigger, { kind: 'schedule' }>) => {
  const { at } = trigger;

  switch (trigger.every) {
    case 'minute':
      return say('every-minutes', 'Every {{length}}', {
        length: countOf(trigger.interval ?? 15, 'minute'),
      });
    case 'hour': {
      const hours = trigger.interval ?? 1;
      const minute = at.slice(3);

      return hours > 1
        ? say('every-hours', 'Every {{length}} at :{{minute}}', {
            length: countOf(hours, 'hour'),
            minute,
          })
        : say('every-hour', 'Every hour at :{{minute}}', { minute });
    }

    case 'day':
      return say('every-day', 'Every day at {{at}}', { at });
    case 'week': {
      const days = (trigger.weekdays?.length ? trigger.weekdays : [1])
        .map((day) => WEEKDAYS[day - 1] ?? '')
        .map((day) => wordOf(`weekday.${day}`, day))
        .join(', ');

      return say('every-week', 'Every {{days}} at {{at}}', { days, at });
    }

    default:
      return say('every-month', 'Monthly on day {{day}} at {{at}}', {
        day: trigger.dayOfMonth ?? 1,
        at,
      });
  }
};

/** "7 days after birth date, every year". */
const dateText = (
  { offsetDays, yearly }: Extract<AutomationTrigger, { kind: 'date' }>,
  label: string,
) => {
  const field = label.toLowerCase();
  const length = countOf(Math.abs(offsetDays), 'day');

  const when =
    offsetDays === 0
      ? say('date-on', 'On {{field}}', { field })
      : offsetDays > 0
        ? say('date-after', '{{length}} after {{field}}', { length, field })
        : say('date-before', '{{length}} before {{field}}', { length, field });

  return yearly ? say('yearly', '{{when}}, every year', { when }) : when;
};

const hookText = (
  trigger: Extract<AutomationTrigger, { kind: 'webhook' }>,
  only: string | null,
) => ({
  title: say('hook-called', 'When its webhook is called'),
  detail:
    [
      trigger.subject &&
        say(
          `hook-by.${trigger.subject.type}.${trigger.subject.by}`,
          `For the ${trigger.subject.type} found by ${HOOK_KEY_WORDS[trigger.subject.by]}`,
        ),
      only,
    ]
      .filter(Boolean)
      .join(' · ') || null,
});

const onlyIf = (conditions: ConditionGroup | undefined, fields: FieldInfo[], value?: string) => {
  const only = describeConditions(conditions, fields, value);

  return only ? say('only-if', 'Only if {{only}}', { only }) : null;
};

export const describeTrigger = (
  trigger: AutomationTrigger,
  events: { type: string; label: string }[],
  fields: FieldInfo[],
  /** The organisation's: scheduled and date triggers run by its clock. */
  timeZone: string,
  firstValue?: string,
): { title: string; detail: string | null } => {
  switch (trigger.kind) {
    case 'event':
      return {
        title: events.find((item) => item.type === trigger.event)?.label ?? trigger.event,
        detail: onlyIf(trigger.conditions, fields, firstValue),
      };
    case 'schedule':
      return {
        title: scheduleText(trigger),
        detail: trigger.audience
          ? audienceText('for', trigger.audience, fields, firstValue)
          : zoneLabel(timeZone),
      };
    case 'date':
      return {
        title: dateText(
          trigger,
          fields.find((item) => item.path === `subject.${trigger.field}`)?.label ?? trigger.field,
        ),
        detail: say('date-at', 'At {{at}} ({{zone}})', {
          at: trigger.at,
          zone: zoneLabel(timeZone),
        }),
      };
    case 'webhook':
      return hookText(trigger, onlyIf(trigger.conditions, fields, firstValue));
    case 'app': {
      const type = appEventType(trigger.app, trigger.trigger);

      return {
        title:
          events.find((item) => item.type === type)?.label ??
          say('app-reports', 'When a connected app reports'),
        detail: onlyIf(trigger.conditions, fields, firstValue),
      };
    }

    case 'manual':
      return {
        title: say('by-hand', 'Started by hand'),
        detail: trigger.audience
          ? audienceText('on', trigger.audience, fields, firstValue)
          : say('chosen-records', 'On chosen records'),
      };
  }
};
