import type { AutomationTrigger, ConditionGroup } from '@erxes/core-contract';
import { createInstance } from 'i18next';
import { getI18n, setI18n } from 'react-i18next';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import automations from '~/i18n/locales/mn/automations.json';
import { describeConditions, describeTrigger } from '../triggerText';

const conditions: ConditionGroup = {
  match: 'any',
  rules: [
    { path: 'subject.primaryEmail', op: 'exists' },
    { path: 'subject.state', op: 'eq', value: 'lead' },
  ],
};

const weekly: AutomationTrigger = {
  kind: 'schedule',
  every: 'week',
  at: '09:00',
  weekdays: [1, 3],
};

const titleOf = (trigger: AutomationTrigger) =>
  describeTrigger(trigger, [], [], 'Asia/Ulaanbaatar').title;

const before = getI18n();

afterEach(() => setI18n(before));

describe('what a trigger says', () => {
  it('is English without the app’s words', () => {
    expect(describeConditions(conditions, [])).toBe('primary email is set or 1 more');
    expect(titleOf(weekly)).toBe('Every Mon, Wed at 09:00');
  });

  it('is in the member’s language', async () => {
    const i18n = createInstance();

    await i18n.init({ lng: 'mn', resources: { mn: { automations } } });
    setI18n(i18n);

    expect(describeConditions(conditions, [])).toBe('primary email бөглөсөн, эсвэл өөр 1 нөхцөл');
    expect(titleOf(weekly)).toBe('Да, Лх гараг бүр 09:00');
  });
});
