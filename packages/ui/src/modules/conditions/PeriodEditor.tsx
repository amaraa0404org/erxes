import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/button';
import { Combobox } from '../../components/combobox';
import { Command } from '../../components/command';
import { useWorkspaceToday } from '../../utils/session';
import { isRule, RelativeAmount } from './conditions';
import { DayEditor, SpanInput } from './DateEditors';
import { between, daysBetween, inPeriod, pathOf, type TFilterRule } from './filterRule';
import { usePeriodText } from './filterText';
import { daysOfPeriod, lastDays, PERIODS, type TDays } from './periods';
import type { ValueEditorProps } from './ValueEditor';

const LAST_DAYS: RelativeAmount[] = [
  { amount: 7, unit: 'days' },
  { amount: 30, unit: 'days' },
];

/** One choice of the menu: what it is called, the days it is today, and the rule it makes. */
type Choice = { key: string; label: string; days: TDays; rule: TFilterRule };

const spanOf = (rule: TFilterRule) =>
  isRule(rule) ? RelativeAmount.safeParse(rule.value).data : undefined;

/** Which of the menu's choices a rule is; undefined for any other days. */
const keyOf = (rule: TFilterRule) => {
  if (!isRule(rule)) return rule.period;

  const span = spanOf(rule);

  return span && `${span.amount}-${span.unit}`;
};

const Days = ({ children }: { children: string }) => (
  <span className="ml-auto text-xs text-muted-foreground tabular-nums">{children}</span>
);

/** Today and the last days, then the calendar's periods, each with the days it is now. */
const PeriodList = ({ rule, onChange, onDone }: ValueEditorProps) => {
  const { t } = useTranslation('views', { keyPrefix: 'filter' });
  const today = useWorkspaceToday();
  const text = usePeriodText();
  const path = pathOf(rule);
  const current = keyOf(rule);

  const [now, ...periods] = PERIODS.map((period): Choice => ({
    key: period,
    label: text.named(period),
    days: daysOfPeriod(period, today),
    rule: inPeriod(path, period, today),
  }));

  const recent = LAST_DAYS.map((value): Choice => ({
    key: `${value.amount}-${value.unit}`,
    label: text.last(value),
    days: lastDays(value, today),
    rule: { path, op: 'within_last', value },
  }));

  const item = (choice: Choice) => (
    <Command.Item
      key={choice.key}
      value={choice.key}
      onSelect={() => {
        onChange(choice.rule);
        onDone?.();
      }}
    >
      <span className="truncate">{choice.label}</span>
      <Days>{text.days(choice.days)}</Days>
      <Combobox.Check className="ml-0" checked={choice.key === current} />
    </Command.Item>
  );

  return (
    <Command className="h-auto" defaultValue={current} label={t('period-of', 'Period')}>
      <Command.List className="m-0 max-h-96">
        <Command.Group>
          {now && item(now)}
          {recent.map(item)}
        </Command.Group>
        <Command.Separator className="mx-0" />
        <Command.Group>{periods.map(item)}</Command.Group>
      </Command.List>
    </Command>
  );
};

/**
 * "Is in": a period; any number of days, weeks or months back; or days picked on the calendar,
 * which opens in the menu's place.
 */
export const PeriodEditor = (props: ValueEditorProps) => {
  const { rule, onChange, onDone } = props;
  const { t } = useTranslation('views', { keyPrefix: 'filter' });
  const text = usePeriodText();
  const [picking, setPicking] = useState(false);
  const path = pathOf(rule);
  const custom = t('custom-range', 'Custom range');
  const picked = isRule(rule) || rule.period ? undefined : daysBetween(rule);

  if (picking) {
    return (
      <div className="flex flex-col">
        <Button
          variant="ghost"
          tone="muted"
          className="h-9 justify-start rounded-none border-b px-2"
          onClick={() => setPicking(false)}
        >
          <IconChevronLeft />
          {custom}
        </Button>
        <DayEditor {...props} rule={isRule(rule) ? between(path, undefined, undefined) : rule} />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <PeriodList {...props} />
      <SpanInput
        rule={{ path, op: 'within_last', value: spanOf(rule) ?? { amount: 30, unit: 'days' } }}
        lead={t('last-amount', 'Last')}
        // An emptied box asks for nothing yet.
        onChange={(next) => {
          if (spanOf(next)?.amount) onChange(next);
        }}
        onDone={onDone}
      />
      <Button
        variant="ghost"
        className="h-9 justify-start gap-2 rounded-none border-t px-3 font-normal"
        onClick={() => setPicking(true)}
      >
        {custom}
        <span className="ml-auto flex items-center gap-2 text-muted-foreground">
          {picked && <Days>{text.days(picked)}</Days>}
          <IconChevronRight />
        </span>
      </Button>
    </div>
  );
};
