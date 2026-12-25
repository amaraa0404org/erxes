import { AutomationEmailDocument, type AutomationStep } from '@erxes/core-contract';
import type { Db } from '@erxes/core-db';
import { renderDocument } from '~/modules/email/document';
import { appLink } from '~/modules/email/email';
import { coreAction } from './actions/catalog';
import { checked } from './actions/context';
import { loadAmounts } from './amounts';
import { fillDocument, isDocument, placeholdersIn } from './emailDocument';
import { loadReferences } from './references';
import type { RunContext } from './runs';
import { expressionText, render, type WholeUnits } from './templates';

/** What a step's placeholders read: the run's context and its automation's steps. */
export interface StepSource {
  context: RunContext;
  steps: AutomationStep[];
}

type InputFields = readonly { key: string; type: string }[];

const splitInput = (action: string, input: Record<string, unknown>) => {
  const key = coreAction(action)?.fields.find((field) => field.type === 'email_body')?.key;

  if (key === undefined || !isDocument(input[key])) return { key: null, plain: input };

  const { [key]: document, ...plain } = input;

  return { key, document, plain };
};

export const inputPlaceholders = (action: string, input: Record<string, unknown>) => {
  const { plain, document } = splitInput(action, input);
  const parsed = AutomationEmailDocument.safeParse(document);

  return [plain, ...(parsed.success ? placeholdersIn(parsed.data) : [])];
};

/** The run's context with the records and the amounts of money the placeholders in `input` name. */
const filledContext = async (tx: Db, input: unknown, { context, steps }: StepSource) => {
  const withRefs = { ...context, refs: await loadReferences(tx, input, context) };

  return { ...withRefs, amounts: await loadAmounts(tx, input, withRefs, steps) };
};

const POST = 'core.webhook.post';

/** JSON written as text: `{ "amount": {{event.payload.amount}} }`, `[…]`. */
const JSON_TEXT = /^\s*(?:\[|\{(?!\{))/;

/**
 * Other systems keep getting amounts in the smallest unit: a web address and its headers, JSON
 * values, and the number inputs of apps and plugins (an invoice's amount).
 */
const wholeUnitsIn = (
  action: string,
  field: InputFields[number] | undefined,
  value: unknown,
): WholeUnits => {
  if (field?.type === 'json')
    return typeof value === 'string' && JSON_TEXT.test(value) ? 'nowhere' : 'text';

  if (action === POST) return 'nowhere';

  return field?.type === 'number' && !action.startsWith('core.') ? 'text' : 'everywhere';
};

/** The words an AI model reads (a question, a goal) with their placeholders filled. */
export const renderWords = async (tx: Db, words: Record<string, unknown>, source: StepSource) => {
  const context = await filledContext(tx, words, source);

  return Object.fromEntries(
    Object.entries(words).map(([key, value]) => [key, render(value, context)]),
  );
};

/** An action step's input with its placeholders filled; `fields` are its inputs as declared. */
export const renderActionInput = async (
  tx: Db,
  step: { action: string; input: Record<string, unknown> },
  source: StepSource,
  fields: InputFields = coreAction(step.action)?.fields ?? [],
) => {
  const { key, document, plain } = splitInput(step.action, step.input);

  const fillPlain = (context: RunContext) =>
    Object.fromEntries(
      Object.entries(plain).map(([name, value]) => {
        const field = fields.find((item) => item.key === name);

        return [name, render(value, context, wholeUnitsIn(step.action, field, value))];
      }),
    );

  if (key === null) return { input: fillPlain(await filledContext(tx, plain, source)), html: null };

  const parsed = checked(AutomationEmailDocument, document);
  const filled = await filledContext(tx, [plain, ...placeholdersIn(parsed)], source);

  const { html, body } = await renderDocument(
    fillDocument(
      parsed,
      (expression, fallback) => expressionText(expression, filled).trim() || fallback,
    ),
    await appLink(tx, ''),
    ({ fallback }) => fallback ?? '',
  );

  return { input: { ...fillPlain(filled), [key]: body }, html };
};
