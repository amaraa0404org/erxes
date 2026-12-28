import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { sweepRemovedRecords } from '~/modules/dataExtensions/hostRecords';
import { adminDb, useTestDatabase } from './db';
import { type CoreClient, useTwoOrgs } from './support';

/** Projects with a client and a crew: one for a company with Bat and Anu, one with neither. */
const setUp = async (api: CoreClient) => {
  await api.dataObjects.create({
    key: 'project',
    singularLabel: 'Project',
    pluralLabel: 'Projects',
  });
  await api.dataFields.relate({
    recordType: 'custom.project',
    key: 'client',
    label: 'Client',
    targetRecordType: 'core.company',
    kind: 'manyToOne',
    inverseKey: 'projects',
    inverseLabel: 'Projects',
  });
  await api.dataFields.relate({
    recordType: 'custom.project',
    key: 'crew',
    label: 'Crew',
    targetRecordType: 'core.customer',
    kind: 'manyToMany',
    inverseKey: 'worksOn',
    inverseLabel: 'Works on',
  });

  const company = await api.companies.create({ primaryName: 'Nomad LLC' });
  const bat = await api.customers.create({ firstName: 'Bat' });
  const anu = await api.customers.create({ firstName: 'Anu' });

  const linked = await api.dataRecords.create({
    objectKey: 'project',
    values: { name: 'Rebrand', client: company.id, crew: [bat.id, anu.id] },
  });

  const alone = await api.dataRecords.create({ objectKey: 'project', values: { name: 'Alone' } });

  return {
    company: company.id,
    bat: bat.id,
    anu: anu.id,
    alone: alone.id,
    /** The company and Bat go to the recycle bin. */
    bin: async () => {
      await api.companies.remove({ ids: [company.id] });
      await api.customers.remove({ ids: [bat.id] });
    },
    links: async () => {
      const { values } = await api.dataRecords.get({ objectKey: 'project', id: linked.id });

      return { client: values.client, crew: values.crew };
    },
  };
};

/** Each project's row version: Postgres gives a row a new one with every write, a needless one too. */
const versions = async (orgId: string) => {
  const { rows } = await adminDb().execute<{ id: string; version: string }>(
    sql`select id, xmin::text as version from ${sql.identifier(`data_${orgId}`)}.obj_project`,
  );

  return Object.fromEntries(rows.map(({ id, version }) => [id, version]));
};

describe('Data Extensions: links to core’s records deleted for good', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('keeps those to a binned record, clears those to a purged one, and writes no other row', async () => {
    const acme = await setUp(t.owner());
    const globex = await setUp(t.other());

    await acme.bin();
    await globex.bin();

    const before = await versions(t.ids.org);
    const theirs = await versions(t.ids.otherOrg);

    await sweepRemovedRecords();
    expect(await acme.links()).toEqual({ client: acme.company, crew: [acme.bat, acme.anu] });
    expect(await versions(t.ids.org)).toEqual(before);

    // Acme deletes them for good; at Globex they can still come back.
    const binned = (await t.owner().trash.list({})).data;

    expect(await t.owner().trash.purge({ ids: binned.map(({ id }) => id) })).toEqual({ purged: 2 });
    await sweepRemovedRecords();

    expect(await acme.links()).toEqual({ client: null, crew: [acme.anu] });
    expect((await versions(t.ids.org))[acme.alone]).toBe(before[acme.alone]);
    expect(await globex.links()).toEqual({
      client: globex.company,
      crew: [globex.bat, globex.anu],
    });
    expect(await versions(t.ids.otherOrg)).toEqual(theirs);
  });
});
