import {
  type AutomationStep,
  CORE_EVENT_TYPES,
  Currency,
  currencyDigits,
  type DataField,
  payloadFields,
} from '@erxes/core-contract';
import { type Db, organizations } from '@erxes/core-db';
import { oneRow } from '~/lib/rows';
import { installedPlugins } from '~/modules/plugins/installedPlugin';
import { coreAction } from './actions/catalog';
import { valueAt } from './conditions';
import { eachStep } from './cursor';
import { type Amount, lookup, pathsIn, REFERENCE, referenceOf } from './templates';

/** What declares a value: the event or the action it came from, and its key there. */
interface Declared {
  by: 'event' | 'action';
  type: string;
  key: string;
}

const EVENT_VALUE = /^(event|steps\.[^.]+\.output\.event)\.payload\.(.+)$/;

const STEP_VALUE = /^steps\.([^.]+)\.output\.(.+)$/;

const CORE_EVENT_FIELDS = new Map<string, DataField[]>(
  CORE_EVENT_TYPES.map((item) => [item.type, 'payload' in item ? payloadFields(item.payload) : []]),
);

const actionsOf = (steps: AutomationStep[]) => {
  const actions = new Map<string, string>();

  eachStep(steps, (step) => {
    if (step.type === 'action') actions.set(step.id, step.action);
  });

  return actions;
};

const declaredBy = (
  path: string,
  context: Record<string, unknown>,
  actions: Map<string, string>,
): Declared | null => {
  const [, event, eventKey] = EVENT_VALUE.exec(path) ?? [];

  if (event && eventKey) {
    const type = valueAt(context, `${event}.type`);

    return typeof type === 'string' ? { by: 'event', type, key: eventKey } : null;
  }

  const [, step, key] = STEP_VALUE.exec(path) ?? [];
  const type = step && actions.get(step);

  return type && key ? { by: 'action', type, key } : null;
};

const coreFields = ({ by, type }: Declared) =>
  by === 'event' ? CORE_EVENT_FIELDS.get(type) : coreAction(type)?.outputs;

/** Whether a declared value is money: core's declarations, else the installed plugins' manifests. */
const moneyCheck = async (tx: Db, declared: Declared[]) => {
  const foreign = declared.some((item) => !coreFields(item));
  const manifests = foreign ? (await installedPlugins(tx)).map((plugin) => plugin.manifest) : [];
  const events = manifests.flatMap((manifest) => manifest?.events ?? []);
  const actions = manifests.flatMap((manifest) => manifest?.actions ?? []);

  const fieldsOf = (item: Declared) =>
    coreFields(item) ??
    (item.by === 'event'
      ? events.find((event) => event.type === item.type)?.fields
      : actions.find((action) => action.type === item.type)?.outputs);

  return (item: Declared) =>
    fieldsOf(item)?.some((field) => field.key === item.key && field.money) ?? false;
};

const isProductPrice = (path: string) => {
  if (!path.includes(REFERENCE)) return false;

  const { type, field } = referenceOf(path);

  return type === 'product' && field === 'price';
};

const amountIn = (stored: number, currency: string): Amount => {
  const digits = currencyDigits(currency);
  const value = stored / 10 ** digits;

  return {
    value,
    text: new Intl.NumberFormat('en', {
      minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
      maximumFractionDigits: digits,
    }).format(value),
  };
};

/**
 * The amounts of money the placeholders in `input` name, by path: erxes keeps them in the
 * currency's smallest unit (150000 for ₮1,500), and people read whole units. The currency is the
 * `currency` next to the amount, else the organisation's.
 */
export const loadAmounts = async (
  tx: Db,
  input: unknown,
  context: Record<string, unknown>,
  steps: AutomationStep[],
) => {
  const actions = actionsOf(steps);

  const named = [...new Set(pathsIn(input))].flatMap((path) => {
    const stored = lookup(context, path);
    const declared = path.includes(REFERENCE) ? null : declaredBy(path, context, actions);

    return typeof stored === 'number' && (declared || isProductPrice(path))
      ? [{ path, stored, declared }]
      : [];
  });

  const isMoney = await moneyCheck(
    tx,
    named.flatMap(({ declared }) => (declared ? [declared] : [])),
  );

  const money = named.filter(({ declared }) => !declared || isMoney(declared));

  if (!money.length) return new Map<string, Amount>();

  const { currency: own } = oneRow(
    await tx.select({ currency: organizations.currency }).from(organizations),
  );

  return new Map(
    money.map(({ path, stored }) => {
      const beside = lookup(context, path.replace(/[^.]+$/, 'currency'));

      return [path, amountIn(stored, Currency.safeParse(beside).data ?? own)] as const;
    }),
  );
};
