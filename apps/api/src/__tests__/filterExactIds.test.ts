import type { ConditionRule } from '@erxes/core-contract';
import { customers } from '@erxes/core-db';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { asc } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { rule, useContacts } from './contacts.fixture';
import { adminDb, useTestDatabase } from './db';

/** What a plugin's `select` of ids does: `exact`, and `orExpr` for a second place of the value. */
describe('a filter field of ids', { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useContacts();

  const FIELDS = {
    'subject.id': { type: 'select', expr: customers.id, exact: true },
    'subject.either': {
      type: 'select',
      expr: customers.id,
      orExpr: customers.ownerId,
      exact: true,
    },
  } satisfies FilterFields;

  const found = async (path: string, op: ConditionRule['op'], value?: unknown) => {
    const rows = await adminDb()
      .select({ name: customers.firstName })
      .from(customers)
      .where(compileFilter(FIELDS, rule(path, op, value)))
      .orderBy(asc(customers.firstName));

    return rows.map((row) => row.name);
  };

  it('compares them as they are, so an index on the column applies', async () => {
    expect(await found('subject.id', 'in', [t.contacts.bat, t.contacts.saraa])).toEqual([
      'Bat',
      'Saraa',
    ]);
    expect(await found('subject.id', 'eq', t.contacts.bat.toUpperCase())).toEqual([]);

    const { sql } = adminDb()
      .select()
      .from(customers)
      .where(compileFilter(FIELDS, rule('subject.id', 'in', ['a'])))
      .toSQL();

    expect(sql).not.toContain('lower(');
  });

  it('holds when either place has the value, and "is not" when neither has', async () => {
    const either = [t.contacts.bat, t.ids.member];
    const others = await found('subject.either', 'not_in', either);

    expect(await found('subject.either', 'in', either)).toEqual(['Bat', 'Dorj']);
    expect(others).toContain('Saraa');
    expect(others).not.toContain('Bat');
    expect(others).not.toContain('Dorj');
  });
});
