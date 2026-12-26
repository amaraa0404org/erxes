import { textOf } from 'erxes-ui';
import { emailText, isEmailDocument } from '~/modules/email/emailDocument';
import { countOf, say } from './say';
import { readableTemplate } from './templateText';
import type { FieldInfo } from './useAutomationFields';

export const truncate = (text: string, length = 60) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

export const valueText = (value: unknown, fields: FieldInfo[]): string => {
  if (Array.isArray(value)) return value.length ? countOf(value.length, 'item') : '';

  if (isEmailDocument(value)) return emailText(value);

  if (typeof value === 'object' && value !== null) {
    const count = Object.keys(value).length;

    return count ? countOf(count, 'field') : '';
  }

  if (value === true) return say('yes', 'yes');

  if (value === false || value === undefined || value === null) return '';

  if (value === 'subject') return say('the-record', 'the record');

  return readableTemplate(textOf(value), fields);
};
