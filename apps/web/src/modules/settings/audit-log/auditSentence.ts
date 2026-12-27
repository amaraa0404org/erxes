import type { AuditEntry } from '@erxes/core-contract';
import { formatMoney, formatter, textOf } from 'erxes-ui';
import { i18n } from '~/i18n';
import { type AuditWords, auditWords } from './auditWords';

type Changes = Record<string, [unknown, unknown]>;

/** A recorded value as said in a sentence; a built-in role's key as its name. */
const value = (input: unknown, words: AuditWords, language: string) => {
  if (input === null || input === undefined || input === '') return words.say('empty');

  if (typeof input === 'string') {
    return i18n.getFixedT(language, 'workspace')(`roles.builtin.${input}.name`, {
      defaultValue: input,
    });
  }

  if (Array.isArray(input)) return input.length ? input.join(', ') : words.say('none');

  return JSON.stringify(input);
};

/** Field names as people say them: `primaryEmail` → "primary email", `customFields.x` → "a property". */
const fieldName = (field: string, words: AuditWords, language: string) => {
  if (field.startsWith('customFields.')) return words.say('a-property');

  if (field === 'tagIds') return words.say('tags');

  const own =
    words.find(`field.${field}`) ||
    i18n.getFixedT(language, 'common')(`activity.fields.${field}`, {
      defaultValue: field.replace(/([A-Z])/g, ' $1'),
    });

  return own.toLowerCase();
};

/** The fields an entry names: the keys of its changes, or of what an update sent. */
const fields = (
  changes: Record<string, unknown> | null,
  words: AuditWords,
  language: string,
): string => {
  const names = Object.keys(changes ?? {}).map((field) => fieldName(field, words, language));

  return names.length > 3
    ? words.say('more-fields', { names: names.slice(0, 3).join(', '), rest: names.length - 3 })
    : names.join(', ');
};

/** A refund's amount; refunds recorded before invoices had other currencies were in MNT. */
const refundAmount = (metadata: Record<string, unknown>, language: string) =>
  typeof metadata.amount === 'number'
    ? formatMoney(
        metadata.amount,
        typeof metadata.currency === 'string' ? metadata.currency : 'MNT',
        language,
      )
    : '';

const humanize = (text: string) => text.replace(/[_.]/g, ' ');

/** Changes to the organisation's settings (`settings.*`). */
const settingSentence = (
  action: string,
  label: string,
  changes: Changes | null,
  words: AuditWords,
  language: string,
) => {
  switch (action) {
    case 'settings.files_changed':
      return words.say('files_changed');
    case 'settings.files_bucket_set':
      return words.say('files_bucket_set', { label });
    case 'settings.files_bucket_removed':
      return words.say('files_bucket_removed', { label });
    case 'settings.audit_retention_changed':
      return changes?.retentionDays
        ? words.say('retention-changed', {
            from: value(changes.retentionDays[0], words, language),
            to: value(changes.retentionDays[1], words, language),
          })
        : words.say('retention');
  }

  return null;
};

/**
 * A member's correction to an owner's points (`loyalty.adjusted`: the target is the customer or
 * company, the label its programme) and changes to loyalty programmes (`loyalty_program.*`).
 */
const loyaltySentence = (entry: AuditEntry, label: string, words: AuditWords, language: string) => {
  const metadata = entry.metadata ?? {};

  switch (entry.action) {
    case 'loyalty.adjusted': {
      const points = typeof metadata.points === 'number' ? metadata.points : 0;
      const size = Math.abs(points);
      const type = entry.targetType ?? 'record';

      return words.say(points < 0 ? 'points-taken' : 'points-given', {
        points: words.say('point', { count: size, points: formatter(language).number(size) }),
        owner: words.find(`target.${type}`, type),
        label,
        reason: textOf(metadata.reason),
      });
    }

    case 'loyalty_program.created':
      return words.say('programme-created', { label });
    case 'loyalty_program.updated': {
      const changed = fields(metadata, words, language);

      return changed
        ? words.say('programme-updated-fields', { label, fields: changed })
        : words.say('programme-updated', { label });
    }

    case 'loyalty_program.archived':
      return words.say('programme-archived', { label });
  }

  return null;
};

/** What became of the workspace itself. */
const workspaceSentence = (
  action: string,
  label: string,
  changes: AuditEntry['changes'],
  words: AuditWords,
  language: string,
) => {
  switch (action) {
    case 'organization.created':
      return words.say('organization-created', { label });
    case 'organization.deleted':
      return words.say('organization-deleted', { label });
    case 'organization.restored':
      return words.say('organization-restored', { label });
    case 'organization.updated':
      return words.say('organization-updated', {
        fields: fields(changes, words, language) || words.say('details'),
      });
  }

  return null;
};

/** Sign-ins, members and their passwords. */
const memberSentence = (entry: AuditEntry, label: string, words: AuditWords, language: string) => {
  const { changes } = entry;
  const metadata = entry.metadata ?? {};

  switch (entry.action) {
    case 'auth.signed_in':
      return words.say('signed_in');
    case 'auth.signed_out':
      return words.say('signed_out');
    case 'auth.sign_in_failed':
      return metadata.reason
        ? words.say('sign-in-failed-reason', { label, reason: textOf(metadata.reason) })
        : words.say('sign-in-failed', { label });
    case 'auth.password_changed':
      return words.say('password_changed');
    case 'auth.password_set':
      return words.say('password_set');
    case 'user.invited':
      return words.say('invited', { label, role: value(metadata.role, words, language) });
    case 'user.role_changed':
      return changes?.role
        ? words.say('role-changed-from', {
            label,
            from: value(changes.role[0], words, language),
            to: value(changes.role[1], words, language),
          })
        : words.say('role-changed', { label });
    case 'user.updated':
      return words.say('user-updated', {
        label,
        fields: fields(changes, words, language) || words.say('profile'),
      });
    case 'user.password_set':
      return words.say('user-password-set', { label });
    case 'user.disabled':
      return words.say('disabled', { label });
    case 'user.enabled':
      return words.say('enabled', { label });
  }

  return null;
};

/** The audit log itself, refunds and files. */
const eventSentence = (entry: AuditEntry, label: string, words: AuditWords, language: string) => {
  const metadata = entry.metadata ?? {};

  switch (entry.action) {
    case 'audit.stream_created':
      return words.say('stream_created', { label, url: textOf(metadata.url) });
    case 'audit.stream_updated':
      return words.say('stream_updated', { label });
    case 'audit.stream_paused':
      return words.say('stream_paused', { label });
    case 'audit.stream_resumed':
      return words.say('stream_resumed', { label });
    case 'audit.stream_removed':
      return words.say('stream_removed', { label });
    case 'audit.exported':
      return words.say('exported', {
        rows: value(metadata.rows, words, language),
        format: textOf(metadata.format ?? 'csv').toUpperCase(),
      });
    case 'payment.refunded':
      return words.say(metadata.method === 'manual' ? 'refunded-outside' : 'refunded', {
        amount: refundAmount(metadata, language),
        label,
        reason: textOf(metadata.reason),
      });
    case 'payment.default_gateway_changed':
      return entry.targetLabel
        ? words.say('gateway-set', { label: entry.targetLabel })
        : words.say('gateway-cleared');
    case 'file.uploaded':
      return words.say('uploaded', { label });
    case 'file.downloaded':
      return words.say('downloaded', { label });
    case 'file.deleted':
      return words.say('file-deleted', { label });
  }

  return null;
};

/**
 * Any other action of core's, as what was done to which record; `null` where the language has no
 * word for it, so the action's own name is read.
 */
const recordSentence = (entry: AuditEntry, label: string, words: AuditWords, language: string) => {
  const [record = '', verb = ''] = entry.action.split('.');
  const own = words.find(`action.${entry.action}`);

  if (own) return label ? `${own}: ${label}` : own;

  const noun = words.find(`noun.${record}`);

  if (!noun) return null;

  if (verb === 'updated' && entry.changes) {
    return words.say('record-fields', {
      noun,
      label,
      fields: fields(entry.changes, words, language),
    });
  }

  if (verb === 'merged') {
    const names = entry.metadata?.mergedNames;

    return words.say('merged', {
      names: (Array.isArray(names) && names.map(textOf).join(', ')) || words.say('records'),
      noun,
      label,
    });
  }

  const done = words.find(`verb.${verb}`, humanize(verb));

  return words.say(label ? 'record-named' : 'record', { verb: done, noun, label });
};

/**
 * One readable sentence for an entry in `language` ("changed Bold's role from Member to
 * Admin"); the actor's name is shown next to it. Plugin actions read from
 * their names (`hr.employee.deleted` → "employee deleted").
 */
export const auditSentence = (entry: AuditEntry, language: string): string => {
  const words = auditWords(language);
  const label = entry.targetLabel ?? entry.targetId ?? '';
  const { changes } = entry;

  const sentence =
    settingSentence(entry.action, label, changes, words, language) ??
    workspaceSentence(entry.action, label, changes, words, language) ??
    loyaltySentence(entry, label, words, language) ??
    memberSentence(entry, label, words, language) ??
    eventSentence(entry, label, words, language) ??
    (entry.source === 'core' ? recordSentence(entry, label, words, language) : null);

  if (sentence) return sentence;

  const action = entry.action.startsWith(`${entry.source}.`)
    ? entry.action.slice(entry.source.length + 1)
    : entry.action;

  const changed = changes ? `: ${fields(changes, words, language)}` : '';

  return `${humanize(action)}${label ? ` · ${label}` : ''}${changed}`;
};
