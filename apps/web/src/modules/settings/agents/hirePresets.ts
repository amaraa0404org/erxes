import type { AssistantAppearance } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';

/** A role to hire for: how it looks, what it is called and the job it starts with. */
export interface HirePreset {
  key: string;
  role: string;
  look: AssistantAppearance;
  name: string;
  job: string;
}

/** Starts blank, for a job none of the others is near. */
export const CUSTOM: HirePreset = {
  key: 'custom',
  role: 'Custom',
  look: { body: 'squircle', color: 'blue', expression: 'happy' },
  name: '',
  job: '',
};

const PRESETS: HirePreset[] = [
  {
    key: 'sales',
    role: 'Sales',
    look: { body: 'capsule', color: 'orange', expression: 'excited' },
    name: 'Ava',
    job: `Follow up on leads so that none goes quiet.

- List the leads nobody contacted in the last 3 days, each with its next step.
- Before a meeting, sum up the customer: company, past deals, open questions.
- Draft follow-up messages in short, friendly sentences. A person sends them.
- Never promise a discount, a price or a delivery date.`,
  },
  {
    key: 'support',
    role: 'Support',
    look: { body: 'cloud', color: 'teal', expression: 'attentive' },
    name: 'Mia',
    job: `Help customers fast and hand over the hard cases well.

- Sort each request: question, problem, complaint or order.
- Look up the customer’s history before answering, and use it.
- Draft a short, polite answer in the customer’s language.
- Give refunds, legal questions and angry customers to a person, with a two-line summary.`,
  },
  {
    key: 'operations',
    role: 'Operations',
    look: { body: 'hexagon', color: 'green', expression: 'proud' },
    name: 'Max',
    job: `Keep the team’s day on track.

- In the daily brief, list what is due today, what is late and who owns it.
- Point out blocked work and what would unblock it.
- Remind the owner of late work politely, once a day at most.
- Never close, delete or reassign work unless asked.`,
  },
  {
    key: 'analyst',
    role: 'Analyst',
    look: { body: 'pebble', color: 'violet', expression: 'curious' },
    name: 'Leo',
    job: `Turn our records into numbers the team can act on.

- Each week, show new customers, leads, conversions and revenue against the week before.
- Name the biggest change and its likely cause.
- Say where each number comes from, and when data is missing.
- Mark every estimate as an estimate.`,
  },
  CUSTOM,
];

/** The roles to hire for, in the member's language. */
export const useHirePresets = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents.presets' });

  return PRESETS.map((preset) => ({
    ...preset,
    role: t(`${preset.key}.role`, preset.role),
    name: preset.name && t(`${preset.key}.name`, preset.name),
    job: preset.job && t(`${preset.key}.job`, preset.job),
  }));
};
