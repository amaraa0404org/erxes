import type { AssistantAppearance } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';

/** A thing it can be told to do: what the member picks, and the line it adds to the brief. */
interface Choice {
  key: string;
  label: string;
  rule: string;
}

/** A duty is on from the start, unless it is an extra. */
interface Duty extends Choice {
  extra?: true;
}

/** A role to hire for: how it looks, what it is called, what it is for and its duties. */
export interface HirePreset {
  key: string;
  role: string;
  look: AssistantAppearance;
  name: string;
  goal: string;
  duties: Duty[];
}

const SALES: HirePreset = {
  key: 'sales',
  role: 'Sales',
  look: { body: 'capsule', color: 'orange', expression: 'excited' },
  name: 'Ava',
  goal: 'Follow up on leads so that none goes quiet.',
  duties: [
    {
      key: 'quiet',
      label: 'Flag quiet leads (3+ days)',
      rule: 'List the leads nobody contacted in the last 3 days, each with its next step.',
    },
    {
      key: 'meeting',
      label: 'Pre-meeting customer brief',
      rule: 'Before a meeting, sum up the customer: company, past deals, open questions.',
    },
    {
      key: 'follow-up',
      label: 'Draft follow-up messages',
      rule: 'Draft a follow-up message for each lead that needs one.',
    },
    {
      key: 'pricing',
      label: 'Hold discounts & pricing',
      rule: 'Never promise a discount, a price or a delivery date.',
    },
    {
      key: 'pipeline',
      label: 'Weekly pipeline summary',
      rule: 'Each week, sum up the pipeline: new, moved, won, lost and stuck deals.',
      extra: true,
    },
  ],
};

/** Starts blank, for a job none of the others is near. */
export const CUSTOM: HirePreset = {
  key: 'custom',
  role: 'Custom',
  look: { body: 'squircle', color: 'blue', expression: 'happy' },
  name: 'Sam',
  goal: '',
  duties: [],
};

const PRESETS: [HirePreset, ...HirePreset[]] = [
  SALES,
  {
    key: 'support',
    role: 'Support',
    look: { body: 'cloud', color: 'teal', expression: 'attentive' },
    name: 'Mia',
    goal: 'Help customers fast and hand over the hard cases well.',
    duties: [
      {
        key: 'sort',
        label: 'Sort incoming requests',
        rule: 'Sort each request: question, problem, complaint or order.',
      },
      {
        key: 'history',
        label: 'Check customer history',
        rule: 'Look up the customer’s history before answering, and use it.',
      },
      {
        key: 'reply',
        label: 'Draft reply in customer’s language',
        rule: 'Draft an answer in the customer’s language.',
      },
      {
        key: 'hand-off',
        label: 'Hand off refunds & legal',
        rule: 'Give refunds, legal questions and angry customers to a person, with a two-line summary.',
      },
      {
        key: 'urgent',
        label: 'Tag urgent cases',
        rule: 'Tag a request as urgent when the customer cannot work or money is at risk.',
        extra: true,
      },
    ],
  },
  {
    key: 'operations',
    role: 'Operations',
    look: { body: 'hexagon', color: 'green', expression: 'proud' },
    name: 'Max',
    goal: 'Keep the team’s day on track.',
    duties: [
      {
        key: 'morning',
        label: 'Morning due & overdue brief',
        rule: 'Each morning, list what is due today, what is late and who owns it.',
      },
      {
        key: 'blocked',
        label: 'Spot blocked work',
        rule: 'Point out blocked work and what would unblock it.',
      },
      {
        key: 'remind',
        label: 'Gentle overdue reminders',
        rule: 'Remind the owner of late work politely, once a day at most.',
      },
      {
        key: 'keep',
        label: 'Never close or reassign',
        rule: 'Never close, delete or reassign work unless asked.',
      },
      {
        key: 'workload',
        label: 'Weekly workload summary',
        rule: 'Each week, show how much open work each person has and who has too much.',
        extra: true,
      },
    ],
  },
  {
    key: 'analyst',
    role: 'Analyst',
    look: { body: 'pebble', color: 'violet', expression: 'curious' },
    name: 'Leo',
    goal: 'Turn our records into numbers the team can act on.',
    duties: [
      {
        key: 'weekly',
        label: 'Weekly growth & revenue diff',
        rule: 'Each week, show new customers, leads, conversions and revenue against the week before.',
      },
      {
        key: 'change',
        label: 'Highlight biggest change',
        rule: 'Name the biggest change and its likely cause.',
      },
      {
        key: 'sources',
        label: 'Cite data sources & gaps',
        rule: 'Say where each number comes from, and when data is missing.',
      },
      {
        key: 'estimates',
        label: 'Label estimates clearly',
        rule: 'Mark every estimate as an estimate.',
      },
      {
        key: 'monthly',
        label: 'Monthly trend digest',
        rule: 'Each month, show how the main numbers moved over the last six months.',
        extra: true,
      },
    ],
  },
  CUSTOM,
];

/** How it writes. */
const STYLES: [Choice, ...Choice[]] = [
  { key: 'brief', label: 'Brief', rule: 'Write briefly: a few short sentences at most.' },
  { key: 'friendly', label: 'Friendly', rule: 'Write warmly, in everyday words.' },
  { key: 'formal', label: 'Formal', rule: 'Write formally and politely.' },
];

/** What it may do without asking. */
const APPROVALS: [Choice, ...Choice[]] = [
  {
    key: 'ask',
    label: 'Draft & ask first',
    rule: 'Draft messages and changes, and ask a person before you send or save them.',
  },
  {
    key: 'routine',
    label: 'Handle routine',
    rule: 'Do routine work without asking. Ask a person first about money, promises, deleting and anything unusual.',
  },
];

export const FIRST_PRESET = PRESETS[0].key;
export const FIRST_STYLE = STYLES[0].key;
export const FIRST_APPROVAL = APPROVALS[0].key;

/** The duties a role starts with. */
export const usualDuties = ({ duties }: HirePreset) =>
  duties.filter(({ extra }) => !extra).map(({ key }) => key);

/** What there is to pick when hiring, in the member's language. */
export const useHirePresets = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });

  const said = <C extends Choice>(group: string, choices: C[]) =>
    choices.map((choice) => ({
      ...choice,
      label: t(`${group}.${choice.key}.label`, choice.label),
      rule: t(`${group}.${choice.key}.rule`, choice.rule),
    }));

  return {
    presets: PRESETS.map((preset) => ({
      ...preset,
      role: t(`presets.${preset.key}.role`, preset.role),
      name: t(`presets.${preset.key}.name`, preset.name),
      goal: preset.goal && t(`presets.${preset.key}.goal`, preset.goal),
      duties: said(`presets.${preset.key}.duties`, preset.duties),
    })),
    styles: said('styles', STYLES),
    approvals: said('approvals', APPROVALS),
  };
};

/** The brief those choices make: what it is for, then a line for each. */
export const briefOf = (goal: string, choices: Choice[], ownRule: string) =>
  [goal, choices.map(({ rule }) => `- ${rule}`).join('\n'), ownRule].filter(Boolean).join('\n\n');
