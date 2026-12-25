import { files, importRows, imports, withOrg } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { inOrder } from '~/lib/sequence';
import { readFileBytes } from '~/modules/files/files.service';
import { defineJob } from '~/modules/jobs/jobs';
import { suggestMapping, transferColumns } from './columns';
import { EMPTY, fail, importOrThrow } from './importState';
import { ParseError, parseSheet } from './parse';

/** Stores the parsed rows and the suggested mapping, unless another run already did. */
const storeSheet = (orgId: string, id: string, sheet: Awaited<ReturnType<typeof parseSheet>>) =>
  withOrg(orgId, async (tx) => {
    const row = await importOrThrow(tx, id, true);

    if (row.status !== 'parsing') return;

    const { headers, rows } = sheet;

    // 1000 rows per insert keeps each statement under the parameter limit.
    const starts = Array.from(
      { length: Math.ceil(rows.length / 1000) },
      (_, chunk) => chunk * 1000,
    );

    await inOrder(starts, (start) =>
      tx.insert(importRows).values(
        rows.slice(start, start + 1000).map((cells, index) => ({
          importId: row.id,
          rowNumber: start + index + 2,
          cells,
        })),
      ),
    );

    const columns = await transferColumns(tx, row.recordType);

    await tx
      .update(imports)
      .set({
        status: 'mapping',
        headers,
        mapping: suggestMapping(headers, columns),
        counts: { ...EMPTY, rows: rows.length },
        updatedAt: sql`now()`,
      })
      .where(eq(imports.id, row.id));
  });

/** Reads the import's file, unless it is larger than this server can hold in memory. */
const readSheet = async (orgId: string, fileId: string) => {
  const { maxSizeMb } = config.imports;

  const [file] = await withOrg(orgId, (tx) =>
    tx.select({ size: files.size }).from(files).where(eq(files.id, fileId)),
  );

  if (file && file.size > maxSizeMb * 1024 * 1024)
    throw new ParseError(`Files to import can be up to ${maxSizeMb} MB: split this one`);

  const { row, body } = await readFileBytes(orgId, fileId);

  return parseSheet(body, row.name, row.contentType);
};

/**
 * Reads the file into rows and suggests the mapping. The file is read from
 * storage between two scopes, so no transaction waits on it.
 */
export const importParseJob = defineJob({
  queue: 'import.parse',
  timeoutSeconds: 300,
  retry: { attempts: 3 },
  payload: z.object({ importId: z.string() }),
  async handle(job) {
    const { orgId } = job;
    const { importId } = job.payload;
    const row = await withOrg(orgId, (tx) => importOrThrow(tx, importId));

    if (row.status !== 'parsing') return;

    const sheet = await readSheet(orgId, row.fileId).catch((error: unknown) => {
      if (error instanceof ParseError) return error;
      throw error;
    });

    if (sheet instanceof ParseError) {
      await withOrg(orgId, (tx) => fail(tx, importId, sheet.message));

      return;
    }

    await storeSheet(orgId, importId, sheet);
  },
  async onDead(job, error, tx) {
    await fail(tx, job.payload.importId, `The file could not be read: ${error}`);
  },
});
