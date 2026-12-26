import { describe, expect, it } from 'vite-plus/test';
import { rule, useContacts } from './contacts.fixture';
import { useTestDatabase } from './db';

describe('saved views', { timeout: 300_000 }, () => {
  useTestDatabase();

  const t = useContacts();

  it('saves views: private to their creator, shared with the team, changed only by who may', async () => {
    const leads = {
      name: 'Golf leads',
      recordType: 'customer' as const,
      filter: rule('subject.primaryEmail', 'contains', 'golf'),
      columns: ['firstName', 'primaryEmail'],
    };

    const mine = await t.member().views.create(leads);

    expect(mine).toMatchObject({
      name: 'Golf leads',
      shared: false,
      editable: true,
      columns: ['firstName', 'primaryEmail'],
    });
    // Private: the owner doesn't see it.
    expect((await t.owner().views.list({ recordType: 'customer' })).data).toEqual([]);

    // A filter that doesn't fit isn't saved.
    await expect(
      t.member().views.create({ ...leads, filter: rule('subject.nope', 'eq', 1) }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });

    // Sharing needs contacts.edit.
    await expect(t.viewer().views.create({ ...leads, shared: true })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });

    const shared = await t.owner().views.create({
      name: 'VIPs',
      recordType: 'customer',
      filter: rule('subject.tagIds', 'contains', t.vip()),
      shared: true,
    });

    expect((await t.viewer().views.list({ recordType: 'customer' })).data).toEqual([
      expect.objectContaining({ name: 'VIPs', shared: true, editable: false }),
    ]);
    await expect(
      t.viewer().views.update({ id: shared.id, name: 'Mine now' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    // Members who edit contacts may change shared views.
    expect(await t.member().views.update({ id: shared.id, name: 'Top VIPs' })).toMatchObject({
      name: 'Top VIPs',
    });
    // Someone else's private view doesn't exist for them.
    await expect(t.owner().views.remove({ id: mine.id })).rejects.toMatchObject({ status: 404 });

    // A view is just its filter, run live.
    const [view] = (await t.owner().views.list({ recordType: 'customer' })).data;

    if (!view?.filter) throw new Error('the shared view or its filter is gone');

    expect(await t.customersWhere(view.filter)).toEqual(['Bat']);
    expect(await t.member().views.remove({ id: mine.id })).toEqual({ ok: true });
  });

  it('lists what each list can be filtered by', async () => {
    const fields = (await t.owner().views.fields({ recordType: 'customer' })).data;

    expect(fields).toContainEqual(
      expect.objectContaining({ path: 'subject.state', type: 'select', group: 'fields' }),
    );
    expect(fields).toContainEqual(
      expect.objectContaining({
        path: t.fields.spend,
        label: 'Spend',
        type: 'number',
        group: 'custom',
      }),
    );
    expect(fields).toContainEqual(
      expect.objectContaining({ path: 'subject.company.industry', group: 'company' }),
    );
    expect(fields).toContainEqual(
      expect.objectContaining({ path: 'subject.lastActivityAt', type: 'date', group: 'activity' }),
    );

    const leadFields = (await t.owner().views.fields({ recordType: 'lead' })).data;

    expect(leadFields.map((field) => field.path)).not.toContain('subject.state');
  });

  it("keeps views of a plugin's list, whose filter the plugin applies", async () => {
    const won = {
      name: 'Won this month',
      recordType: 'sales:deal' as const,
      // A plugin's field: core stores it as it is, the plugin's API runs it.
      filter: rule('subject.stageId', 'eq', 'won'),
      search: 'acme',
    };

    // Any member may share one; a viewer too.
    const shared = await t.viewer().views.create({ ...won, shared: true });

    expect(shared).toMatchObject({ recordType: 'sales:deal', shared: true, editable: true });
    expect((await t.member().views.list({ recordType: 'sales:deal' })).data).toEqual([
      expect.objectContaining({ name: 'Won this month', search: 'acme', editable: true }),
    ]);
    // Another plugin's list, or core's, doesn't show it.
    expect((await t.member().views.list({ recordType: 'sales:ticket' })).data).toEqual([]);
    expect((await t.member().views.list({ recordType: 'customer' })).data).not.toContainEqual(
      expect.objectContaining({ id: shared.id }),
    );

    expect(
      await t.member().views.update({ id: shared.id, filter: rule('subject.amount', 'gt', 5) }),
    ).toMatchObject({ filter: rule('subject.amount', 'gt', 5) });

    // Asked for without a list: those of every list, and nobody else's own ones.
    const own = await t.owner().views.create({ name: 'Mine', recordType: 'lead' });
    const every = (await t.owner().views.list({})).data.map(({ id }) => id);

    expect(every).toEqual(expect.arrayContaining([shared.id, own.id]));
    expect((await t.member().views.list({})).data.map(({ id }) => id)).not.toContain(own.id);

    // Nor those of a list they may not see.
    const receipts = await t
      .owner()
      .views.create({ name: 'Returned', recordType: 'ebarimt_receipt', shared: true });

    const listed = async (who: 'owner' | 'viewer') =>
      (await t[who]().views.list({})).data.some(({ id }) => id === receipts.id);

    expect([await listed('owner'), await listed('viewer')]).toEqual([true, false]);
    await expect(t.viewer().views.list({ recordType: 'ebarimt_receipt' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });

    // Only `<plugin>:<record>` names a plugin's list.
    await expect(
      t.member().views.create({ ...won, recordType: 'Sales:Deal' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('keeps at most 300 shared views in a workspace and 200 of one’s own', async () => {
    const save = (who: 'member' | 'owner', shared: boolean) =>
      t[who]().views.create({ name: 'One of many', recordType: 'sales:deal', shared });

    const fill = async (who: 'member' | 'owner', shared: boolean, max: number) => {
      const { data } = await t[who]().views.list({});
      const has = data.filter((view) => view.shared === shared).length;

      // One is left to save, and two ask at once.
      for (let left = max - 1 - has; left > 0; left -= 20) {
        await Promise.all(Array.from({ length: Math.min(left, 20) }, () => save(who, shared)));
      }

      const both = await Promise.allSettled([save(who, shared), save(who, shared)]);

      expect(both.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
      await expect(save(who, shared)).rejects.toMatchObject({
        code: 'VIEW_LIMIT',
        data: { shared, max },
      });
    };

    await fill('owner', true, 300);

    // Nor by sharing one's own, but anything else of a view still changes.
    const own = await save('member', false);

    await expect(t.member().views.update({ id: own.id, shared: true })).rejects.toMatchObject({
      code: 'VIEW_LIMIT',
      data: { shared: true, max: 300 },
    });
    await fill('member', false, 200);

    const [team] = (await t.member().views.list({})).data;

    if (!team) throw new Error('the shared views are gone');

    expect(
      await t.member().views.update({ id: team.id, name: 'Renamed', shared: true }),
    ).toMatchObject({ name: 'Renamed' });

    // Every list's views come whole, and another member has room of their own.
    const seen = async (who: 'member' | 'owner', shared: boolean) =>
      (await t[who]().views.list({})).data.filter((view) => view.shared === shared);

    expect(await seen('owner', true)).toHaveLength(300);
    expect(await seen('member', false)).toHaveLength(200);
    expect(await save('owner', false)).toMatchObject({ shared: false });

    // One less is room for one.
    await t.owner().views.remove({ id: team.id });
    expect(await t.member().views.update({ id: own.id, shared: true })).toMatchObject({
      shared: true,
    });
  });
});
