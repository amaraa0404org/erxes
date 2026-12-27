// @vitest-environment happy-dom
import type { AuditEntry } from '@erxes/core-contract';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { auditSentence } from '../auditSentence';

const entry = (row: Partial<AuditEntry>): AuditEntry => ({
  id: 'entry1',
  actorType: 'user',
  actorId: 'user1',
  action: 'auth.signed_in',
  targetType: null,
  targetId: null,
  targetLabel: null,
  changes: null,
  metadata: null,
  ip: null,
  userAgent: null,
  source: 'core',
  createdAt: '2026-11-22T00:00:00.000Z',
  agentKeyId: null,
  agentKeyName: null,
  ...row,
});

describe('an audit entry in Mongolian', () => {
  // Field names are the activity's words, which load with the language.
  beforeAll(async () => {
    await i18nReady;
    await i18n.changeLanguage('mn');

    return () => i18n.changeLanguage('en');
  });

  it.each<[string, Partial<AuditEntry>, string]>([
    ['auth.signed_in', {}, 'нэвтэрсэн'],
    ['auth.two_factor_enabled', {}, 'хоёр шатлалт баталгаажуулалтыг асаасан'],
    [
      'user.role_changed',
      { targetLabel: 'Bold', changes: { role: ['member', 'owner'] } },
      'үүрэг өөрчилсөн: Bold (Гишүүн → Эзэмшигч)',
    ],
    ['webhook.created', { targetLabel: 'Orders' }, 'вэбхүүк үүсгэсэн: Orders'],
    ['tag.created', {}, 'шошго үүсгэсэн'],
    [
      'customer.updated',
      { targetLabel: 'Nora', changes: { firstName: ['Nor', 'Nora'] } },
      'харилцагч шинэчилсэн: Nora (нэр)',
    ],
    [
      'organization.updated',
      { changes: { timezone: ['UTC', 'Asia/Ulaanbaatar'] } },
      'байгууллагын мэдээлэл өөрчилсөн: цагийн бүс',
    ],
    ['role.deleted', { targetLabel: 'Sales' }, 'үүргийг устгасан: Sales'],
  ])('reads %s', (action, row, sentence) => {
    expect(auditSentence(entry({ action, ...row }), 'mn')).toBe(sentence);
  });
});
