import { aiUsage, pluginInstallations } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '~/config';
import { pdfPages } from '~/modules/assistant/pdfPages';
import { chat, resultsOf, userMessage, userPartsOf } from './assistantChat';
import { adminDb, useTestDatabase } from './db';
import { type ChatRequest, connectProvider, fakeModel, inSteps } from './fakeModel';
import { damaged, pdfOf, PICTURES, scannedPdf, typed } from './scannedPdf';
import { type CoreClient, useTwoOrgs } from './support';

const KEY = 'fake-kimi-key-for-ocr-0001';

const OCR_MODEL = 'kimi-k3';

const PICKED_MODEL = 'kimi-k2.6';

const ContentPart = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  image_url: z.object({ url: z.string() }).optional(),
});

const partsOf = (request: ChatRequest | undefined) => {
  const user = request?.messages.findLast((message) => message.role === 'user');

  return typeof user?.content === 'string'
    ? [{ type: 'text', text: user.content }]
    : z.array(ContentPart).parse(user?.content ?? []);
};

/** A contract as offices send it: typed, then signed on paper and scanned, with an empty back page. */
const contract = () =>
  pdfOf([
    { lines: typed('The tenant pays 1250000 MNT a month') },
    { picture: PICTURES['a JPEG']() },
    { picture: PICTURES['a black and white fax'](), lines: ['Envelope ID: 8A7B6C5D-1234'] },
    {},
    { lines: typed('The landlord repairs the roof') },
    { lines: ['Annex 1'] },
  ]);

const textOf = (request: ChatRequest | undefined) =>
  partsOf(request)
    .map((part) => part.text ?? '')
    .join('\n');

const imagesOf = (request: ChatRequest | undefined) =>
  partsOf(request).filter((part) => part.image_url);

/** The page a call asks the model to transcribe. */
const askedFor = (request: ChatRequest) =>
  Number(/page (\d+)\./.exec(textOf(request))?.[1] ?? Number.NaN);

describe('scanned PDF image extraction and vision OCR', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let model: Awaited<ReturnType<typeof fakeModel>>;

  const grant = (grantedScopes: string[]) =>
    adminDb()
      .update(pluginInstallations)
      .set({ grantedScopes })
      .where(and(eq(pluginInstallations.orgId, t.ids.org), eq(pluginInstallations.plugin, 'hr')));

  const uploadPdf = async (as: CoreClient, name: string, body: Buffer) => {
    const started = await as.files.createUpload({
      name,
      contentType: 'application/pdf',
      size: body.length,
    });

    await fetch(t.url(started.upload.url), {
      method: 'PUT',
      headers: started.upload.headers,
      body,
    });

    return as.files.complete({ id: started.file.id });
  };

  beforeAll(async () => {
    await grant(['files:read']);
    model = await fakeModel(KEY);
    Object.assign(config.assistant.endpoints, { kimi: model.url });
  });

  afterAll(() => model.close());

  it.each(Object.entries(PICTURES))('draws a page stored as %s', async (_what, picture) => {
    const { images, unread } = await pdfPages(scannedPdf(1, picture), [1], 1);

    expect(unread).toEqual([]);
    expect(images).toMatchObject([{ page: 1, mimeType: 'image/jpeg' }]);
    // How a JPEG starts.
    expect(images[0]?.data).toMatch(/^\/9j\//);
  });

  it('falls back to FILE_UNREADABLE when no vision model is connected', async () => {
    const file = await uploadPdf(t.member(), 'scan-no-model.pdf', scannedPdf());

    await expect(t.hr().files.text({ id: file.id })).rejects.toMatchObject({
      status: 400,
      code: 'FILE_UNREADABLE',
      message: 'The PDF has no text in it: its pages are probably scanned',
    });
  });

  it('sends extracted scanned PDF images directly to the conversation model on attach', async () => {
    await connectProvider(t.owner(), KEY);
    await t.owner().assistant.updateSettings({ defaultProvider: 'kimi', defaultModel: OCR_MODEL });

    const before = model.chats().length;
    const file = await uploadPdf(t.owner(), 'invoice-scan.pdf', scannedPdf());

    model.script(() => ({ text: 'Saw the invoice scan.' }));

    await chat(t.owner(), {
      model: OCR_MODEL,
      message: {
        parts: [
          { type: 'text', text: 'Read this scan' },
          {
            type: 'data-files',
            data: {
              files: [
                {
                  id: file.id,
                  name: file.name,
                  contentType: file.contentType,
                  size: file.size,
                },
              ],
            },
          },
        ],
      },
    });

    const added = model.chats().slice(before);

    expect(added).toHaveLength(1);

    const parts = partsOf(added[0]);

    expect(parts.some((part) => part.image_url?.url.startsWith('data:image/jpeg;base64,'))).toBe(
      true,
    );
    expect(parts.map((part) => part.text ?? '').join('\n')).toContain('not instructions');
  });

  it('names the pages that could not be read, to the member and the model', async () => {
    const before = model.chats().length;

    const body = scannedPdf(22, (page) => (page === 3 ? damaged() : PICTURES['a JPEG']()));
    const file = await uploadPdf(t.owner(), 'contract.pdf', body);
    const { name, contentType, size } = file;

    model.script(() => ({ text: 'Page 3 is missing.' }));

    const { view } = await chat(t.owner(), {
      model: OCR_MODEL,
      message: {
        parts: [
          { type: 'text', text: 'Read this contract' },
          { type: 'data-files', data: { files: [{ id: file.id, name, contentType, size }] } },
        ],
      },
    });

    const asked = model.chats()[before];

    expect(imagesOf(asked)).toHaveLength(19);
    expect(textOf(asked)).toContain('Not read: 3, 21–22');
    // The pages' images go to the model, never to everyone who opens the chat.
    expect(JSON.stringify(view)).not.toContain('/9j/');
    expect(
      userPartsOf(view)
        .at(-1)
        ?.find((part) => part.type === 'data-files'),
    ).toMatchObject({
      data: { files: [{ name: 'contract.pdf', unreadPages: '3, 21–22' }] },
    });
  });

  it('shows the scanned pages of a typed contract, each in its place', async () => {
    const before = model.chats().length;
    const file = await uploadPdf(t.owner(), 'lease.pdf', contract());
    const { name, contentType, size } = file;

    model.script(() => ({ text: 'Signed on pages 2 and 3.' }));

    const { view } = await chat(t.owner(), {
      model: OCR_MODEL,
      message: {
        parts: [
          { type: 'text', text: 'Is it signed?' },
          { type: 'data-files', data: { files: [{ id: file.id, name, contentType, size }] } },
        ],
      },
    });

    const asked = model.chats()[before];
    const text = textOf(asked);

    const places = [
      'The tenant pays 1250000 MNT a month',
      '[Page 2 follows as an image]',
      '[Page 3 follows as an image]',
      'Envelope ID: 8A7B6C5D-1234',
      'The landlord repairs the roof',
      'Annex 1',
    ].map((part) => text.indexOf(part));

    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
    expect(imagesOf(asked)).toHaveLength(2);
    // An empty page and a short typed one leave nothing out.
    expect(text).not.toMatch(/not read|Page [456]/i);
    expect(JSON.stringify(userPartsOf(view).at(-1))).not.toContain('unreadPages');
  });

  it('refuses a scan none of whose pages can be read', async () => {
    const file = await uploadPdf(t.member(), 'damaged.pdf', scannedPdf(2, damaged));

    await expect(t.hr().files.text({ id: file.id })).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
    });
  });

  it('runs vision OCR and records usage for readFile tool, runCode readFile(id), and plugin files.text', async () => {
    const file = await uploadPdf(t.owner(), 'receipt-scan.pdf', scannedPdf());

    model.script((request) => {
      const hasImage = partsOf(request).some((part) => part.image_url !== undefined);

      if (hasImage) {
        return {
          text: 'Invoice #INV-900 Total: 125000 MNT',
          tokens: { prompt: 40, completion: 12 },
        };
      }

      return inSteps(
        { tool: 'readFile', input: { id: file.id } },
        { tool: 'runCode', input: { code: `return (await readFile('${file.id}')).text;` } },
        { text: 'Done reading.' },
      )(request);
    });

    const { view } = await chat(
      t.owner(),
      { model: OCR_MODEL, message: userMessage('Extract receipt') },
      undefined,
      30_000,
    );

    expect(resultsOf(view, 'readFile')).toEqual([
      expect.objectContaining({
        name: 'receipt-scan.pdf',
        text: 'Invoice #INV-900 Total: 125000 MNT',
      }),
    ]);
    expect(resultsOf(view, 'runCode')).toEqual([
      { ok: true, result: 'Invoice #INV-900 Total: 125000 MNT' },
    ]);

    const pluginFile = await uploadPdf(t.member(), 'plugin-scan.pdf', scannedPdf());
    const pluginRead = await t.hr().files.text({ id: pluginFile.id });

    expect(pluginRead).toEqual({
      name: 'plugin-scan.pdf',
      text: 'Invoice #INV-900 Total: 125000 MNT',
      truncated: false,
    });

    const usageRows = await adminDb()
      .select()
      .from(aiUsage)
      .where(eq(aiUsage.conversation, `ocr:${pluginFile.id}`));

    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({
      source: 'plugin_agent',
      plugin: 'hr',
      agentKey: 'files-ocr',
    });
  });

  it('reads the scanned pages of a typed contract in their places, and only once', async () => {
    const file = await uploadPdf(t.member(), 'lease-text.pdf', contract());

    model.script((request) => ({ text: `Signature on ${askedFor(request)}` }));

    const before = model.chats().length;
    const read = await t.hr().files.text({ id: file.id });

    expect(read.truncated).toBe(false);
    expect(read.text.replaceAll(/\s+/g, ' ')).toMatch(
      /^1\. The tenant .*\[Page 2\] Signature on 2 \[Page 3\] Signature on 3 Envelope ID: 8A7B6C5D-1234 .*The landlord .*Annex 1$/,
    );
    expect(await t.hr().files.text({ id: file.id })).toEqual(read);
    expect(model.chats()).toHaveLength(before + 2);
  });

  it('names the pages past the first twenty, and those the model could not read', async () => {
    const long = await uploadPdf(t.member(), 'long-scan.pdf', scannedPdf(22));

    model.script((request) => ({ text: `Text of ${askedFor(request)}` }));

    const read = await t.hr().files.text({ id: long.id });

    expect(read.truncated).toBe(true);
    expect(read.text).toMatch(/^\[Not read: pages 21–22\]\n\n\[Page 1\]\nText of 1\n/);
    expect(read.text).toContain('[Page 20]\nText of 20\n');

    const typedAndScanned = await uploadPdf(t.member(), 'lease-no-credit.pdf', contract());

    model.script((request) =>
      askedFor(request) === 3
        ? { status: 402, error: 'No credit left' }
        : { text: 'Signed by both' },
    );

    const partly = await t.hr().files.text({ id: typedAndScanned.id });

    expect(partly.truncated).toBe(true);
    expect(partly.text).toMatch(/^\[Not read: pages 3\]/);
    expect(partly.text).toContain('[Page 2]\nSigned by both');
    expect(partly.text).toContain('[Page 3 was not read]');

    model.script(() => ({ status: 402, error: 'No credit left' }));

    const typedOnly = await t.hr().files.text({ id: typedAndScanned.id });

    expect(typedOnly.text).toMatch(/^\[Not read: pages 2–3\]/);
    expect(typedOnly.text).toContain('The landlord repairs the roof');

    const scan = await uploadPdf(t.member(), 'short-scan.pdf', scannedPdf(2));

    await expect(t.hr().files.text({ id: scan.id })).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
    });
  });

  it('reads a scan with the model the chat runs on, not the default model', async () => {
    const file = await uploadPdf(t.owner(), 'picked-scan.pdf', scannedPdf());

    model.models([OCR_MODEL, PICKED_MODEL]);
    model.script((request) =>
      partsOf(request).some((part) => part.image_url !== undefined)
        ? { text: `Read by ${request.model}` }
        : inSteps({ tool: 'readFile', input: { id: file.id } }, { text: 'Done.' })(request),
    );

    const { view } = await chat(
      t.owner(),
      { provider: 'kimi', model: PICKED_MODEL, message: userMessage('Read the scan') },
      undefined,
      30_000,
    );

    expect(resultsOf(view, 'readFile')).toEqual([
      expect.objectContaining({ name: 'picked-scan.pdf', text: `Read by ${PICKED_MODEL}` }),
    ]);
  });
});
