import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { chat, userMessage } from './assistantChat';
import { useTestDatabase } from './db';
import { type ChatRequest, connectProvider, fakeModel } from './fakeModel';
import { scannedPdf } from './scannedPdf';
import { useTwoOrgs } from './support';

const KEY = 'fake-erxes-ai-key-0001';

/** The request without its cache marks, which move on with every message. */
const unmarked = ({ messages, tools }: ChatRequest) => {
  const clean: unknown = JSON.parse(
    JSON.stringify({ messages, tools }, (key, value: unknown) =>
      key === 'cache_control' ? undefined : value,
    ),
  );

  return clean;
};

/** How long each marked part of the request is to be kept. */
const marksOf = (request: ChatRequest | undefined) =>
  [...JSON.stringify(request).matchAll(/"cache_control":(\{[^}]*\})/g)].map(
    ([, mark = '']): unknown => JSON.parse(mark),
  );

describe('the scanned pages of a chat at the provider', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let model: Awaited<ReturnType<typeof fakeModel>>;

  beforeAll(async () => {
    model = await fakeModel(KEY);
    model.models(['anthropic/claude-sonnet-5.5']);
    Object.assign(config.assistant.endpoints, { erxes: model.url });
    await connectProvider(t.owner(), KEY, 'erxes');
  });

  afterAll(() => model.close());

  const scan = async (pages: number) => {
    const api = t.owner();
    const body = scannedPdf(pages);

    const { file, upload } = await api.files.createUpload({
      name: `lease-${pages}.pdf`,
      contentType: 'application/pdf',
      size: body.length,
    });

    await fetch(t.url(upload.url), { method: 'PUT', headers: upload.headers, body });

    const { id, name, contentType, size } = await api.files.complete({ id: file.id });

    return { type: 'data-files', data: { files: [{ id, name, contentType, size }] } };
  };

  /** What the provider gets for a scan of `pages` pages and for the message after it. */
  const twoMessages = async (pages: number) => {
    const before = model.chats().length;
    const text = { type: 'text', text: 'Read this lease' };

    const { threadId } = await chat(t.owner(), {
      message: { parts: [text, await scan(pages)] },
    });

    await chat(t.owner(), { threadId, message: userMessage('Who signed it?') });

    return model.chats().slice(before);
  };

  it('are kept for an hour, and the next message sends them unchanged', async () => {
    const [first, second] = await twoMessages(8);

    if (!first || !second) throw new Error('The model was not asked twice');

    const earlier = unmarked(first);

    expect(
      unmarked({ ...second, messages: second.messages.slice(0, first.messages.length) }),
    ).toEqual(earlier);
    expect(
      new Set(
        marksOf(first)
          .concat(marksOf(second))
          .map((mark) => JSON.stringify(mark)),
      ),
    ).toEqual(new Set([JSON.stringify({ type: 'ephemeral', ttl: '1h' })]));
  });

  it('take the usual five minutes when there are few', async () => {
    const [first] = await twoMessages(1);

    expect(marksOf(first)).toContainEqual({ type: 'ephemeral' });
    expect(marksOf(first)).not.toContainEqual({ type: 'ephemeral', ttl: '1h' });
  });
});
