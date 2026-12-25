import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { storeServerFile } from '~/modules/files/files.service';
import { useTestDatabase } from './db';
import { settle } from './settle';
import { useTwoOrgs } from './support';

describe('imports of files that cannot be read', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  /** A file as if uploaded through /files. */
  const upload = (name: string, body: string) =>
    storeServerFile(t.ids.org, { name, contentType: 'text/csv', body: Buffer.from(body) });

  const limits = { ...config.imports };

  afterEach(() => {
    config.imports = { ...limits };
  });

  /** The import of a file, after it was read. */
  const imported = async (name: string, body: string) => {
    const file = await upload(name, body);

    const { id } = await t
      .owner()
      .transfer.createImport({ recordType: 'customer', fileId: file.id });

    await settle();

    return t.owner().transfer.import({ id });
  };

  it('fails the import with the reason the file could not be read', async () => {
    expect(await imported('empty.csv', 'Name,Email\n')).toMatchObject({
      status: 'failed',
      error: 'The file has no rows under its header',
      counts: { rows: 0 },
    });
  });

  it('refuses a file larger than the server can hold in memory', async () => {
    config.imports.maxSizeMb = 0.0001;

    expect(await imported('large.csv', `Name\n${'Bat\n'.repeat(100)}`)).toMatchObject({
      status: 'failed',
      error: 'Files to import can be up to 0.0001 MB: split this one',
    });
  });

  it('refuses more rows than the server can hold in memory', async () => {
    config.imports.maxRows = 2;

    expect(await imported('long.csv', 'Name\nBat\nBold\nSaraa\n')).toMatchObject({
      status: 'failed',
      error: 'At most 2 rows per import (this file has 3)',
    });
  });
});
