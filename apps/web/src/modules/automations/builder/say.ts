import { getI18n } from 'react-i18next';

type Values = Record<string, string | number>;

const fill = (text: string, values: Values) =>
  text.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ''));

/** An `automations` string by its key, outside a component; `english` until the app's words are in. */
export const wordOf = (key: string, english: string, values: Values = {}): string => {
  const text: unknown = getI18n()?.t(`automations:${key}`, { ...values, defaultValue: english });

  return typeof text === 'string' ? text : fill(english, values);
};

/** A piece of the sentences that describe a flow, in the member's language. */
export const say = (key: string, english: string, values?: Values) =>
  wordOf(`say.${key}`, english, values);

type Counted =
  | 'condition'
  | 'member'
  | 'tag'
  | 'item'
  | 'field'
  | 'minute'
  | 'hour'
  | 'day'
  | 'week';

/** "1 tag", "3 tags". */
export const countOf = (count: number, unit: Counted) =>
  say(`count.${unit}`, `{{count}} ${unit}${count === 1 ? '' : 's'}`, { count });
