import { pluginInstallations } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { OfficeParser } from 'officeparser';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { adminDb, useTestDatabase } from './db';
import { pdfOf } from './scannedPdf';
import { type CoreClient, useTwoOrgs } from './support';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const docx = async (markdown: string) => {
  const ast = await OfficeParser.parseOffice(Buffer.from(markdown), { fileType: 'md' });
  const { value } = await ast.to('docx');

  return Buffer.from(z.instanceof(Uint8Array).parse(value));
};

describe("a file's text", () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const grant = (grantedScopes: string[]) =>
    adminDb()
      .update(pluginInstallations)
      .set({ grantedScopes })
      .where(and(eq(pluginInstallations.orgId, t.ids.org), eq(pluginInstallations.plugin, 'hr')));

  const upload = async (as: CoreClient, name: string, contentType: string, body: Buffer) => {
    const started = await as.files.createUpload({ name, contentType, size: body.length });

    await fetch(t.url(started.upload.url), {
      method: 'PUT',
      headers: started.upload.headers,
      body,
    });

    return (await as.files.complete({ id: started.file.id })).id;
  };

  const reading = async (name: string, contentType: string, body: Buffer) =>
    t.hr().files.text({ id: await upload(t.member(), name, contentType, body) });

  beforeAll(() => grant(['files:read']));

  it('reads a document a member uploaded', async () => {
    const id = await upload(
      t.member(),
      'warranty.docx',
      DOCX,
      await docx('# Warranty\n\nБаталгаа 12 сар.'),
    );

    const read = await t.hr().files.text({ id });

    expect(read).toMatchObject({ name: 'warranty.docx', truncated: false });
    expect(read.text).toContain('Баталгаа 12 сар.');
  });

  it('gives the start of a JSON file too long to give whole, and says so', async () => {
    const read = await reading(
      'numbers.json',
      'application/json',
      Buffer.from(JSON.stringify(Array.from({ length: 1_100_000 }, () => 1))),
    );

    expect(read.truncated).toBe(true);
    expect(read.text).toHaveLength(2_000_000);
  });

  it('says why a file has no text to give', async () => {
    await expect(reading('photo.png', 'image/png', Buffer.from('x'))).rejects.toMatchObject({
      status: 400,
      code: 'FILE_NOT_TEXT',
    });
    await expect(reading('empty.pdf', 'application/pdf', pdfOf([{}]))).rejects.toMatchObject({
      status: 400,
      code: 'FILE_UNREADABLE',
      message: 'Every page of the PDF is empty',
    });
    await expect(reading('broken.docx', DOCX, Buffer.from('PK broken'))).rejects.toMatchObject({
      status: 400,
      code: 'FILE_UNREADABLE',
    });
  });

  it("keeps another organisation's file, and needs files:read", async () => {
    const theirs = await upload(t.other(), 'secret.txt', 'text/plain', Buffer.from('theirs'));
    const ours = await upload(t.owner(), 'ours.txt', 'text/plain', Buffer.from('ours'));

    await expect(t.hr().files.text({ id: theirs })).rejects.toMatchObject({ status: 404 });
    await expect(t.owner().files.text({ id: ours })).rejects.toMatchObject({ status: 403 });

    await grant([]);
    await expect(t.hr().files.text({ id: ours })).rejects.toMatchObject({
      status: 403,
      code: 'SCOPE_REQUIRED',
    });
  });
});
