import { once } from 'node:events';
import { deserialize } from 'node:v8';
import { type WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { frameOf } from '~/compute/protocol';
import { config } from '~/config';
import { pageList, shortPageList } from '~/modules/assistant/pageMarks';
import { pdfPages } from '~/modules/assistant/pdfPages';
import type { FromPdfPages } from '~/modules/assistant/pdfPages.worker';

const Job = z.object({
  data: z.object({ look: z.array(z.int()).optional(), draw: z.array(z.int()).default([]) }),
});

const JPEG = new Uint8Array([255, 216, 255]);

const runners: WebSocketServer[] = [];

const send = (socket: WebSocket, message: FromPdfPages) =>
  socket.send(frameOf({ type: 'message', message }));

const LOOK = 0;

/**
 * A compute runner for a PDF of which every page asked about needs a picture. It breaks as often as
 * `breaks` says while it draws a page, or on `LOOK`. Answers what it was asked to draw.
 */
const runnerThat = async (breaks: Record<number, number>) => {
  const server = new WebSocketServer({ port: 0 });
  const left = new Map(Object.entries(breaks).map(([page, times]) => [Number(page), times]));
  const asked: number[][] = [];

  const breaksOn = (page: number) => {
    const times = left.get(page) ?? 0;

    left.set(page, times - 1);

    return times > 0;
  };

  runners.push(server);
  server.on('connection', (socket) => {
    socket.once('message', (frame: Buffer) => {
      const { look, draw } = Job.parse(deserialize(frame)).data;

      if (look) {
        if (breaksOn(LOOK)) {
          socket.terminate();

          return;
        }

        send(socket, { type: 'pictured', pages: look });
      } else asked.push(draw);

      for (const page of draw) {
        if (breaksOn(page)) {
          socket.terminate();

          return;
        }

        send(socket, { type: 'page', page, jpeg: JPEG });
      }

      send(socket, { type: 'done' });
    });
  });
  await once(server, 'listening');

  const { port } = z.object({ port: z.number() }).parse(server.address());

  config.compute.url = `http://127.0.0.1:${port}`;

  return { asked };
};

const read = async (bare = [1, 2, 3, 4, 5], most = 20) => {
  const { images, unread } = await pdfPages(Buffer.from('%PDF-'), bare, most);

  return { pages: images.map(({ page }) => page), unread };
};

describe('the pages of a scan, when their runner breaks', () => {
  afterEach(() => {
    config.compute.url = undefined;
    runners.splice(0).forEach((server) => server.close());
  });

  it('goes on in a new runner from the page it was at', async () => {
    const runner = await runnerThat({ 3: 1 });

    expect(await read()).toEqual({ pages: [1, 2, 3, 4, 5], unread: [] });
    expect(runner.asked).toHaveLength(3);
    expect(runner.asked).toEqual(
      expect.arrayContaining([
        [1, 3, 5],
        [2, 4],
        [3, 5],
      ]),
    );
  });

  it('leaves out only the page that breaks it again', async () => {
    await runnerThat({ 3: 2 });

    expect(await read()).toEqual({ pages: [1, 2, 4, 5], unread: [3] });
  });

  it('draws every page asked about when it breaks while looking at them', async () => {
    await runnerThat({ [LOOK]: 2 });

    expect(await read([2, 7])).toEqual({ pages: [2, 7], unread: [] });
  });

  it('draws the first pages, and names the others', async () => {
    await runnerThat({});

    expect(await read([2, 4, 6, 8], 2)).toEqual({ pages: [2, 4], unread: [6, 8] });
  });

  it('waits for a busy runner, and blames no page', async () => {
    config.compute.url = 'http://127.0.0.1:1';

    const waiting = read();

    setTimeout(() => void runnerThat({}), 1200);

    expect(await waiting).toEqual({ pages: [1, 2, 3, 4, 5], unread: [] });
  });
});

it('takes only pages in their order from a runner someone took over', async () => {
  const server = new WebSocketServer({ port: 0 });

  server.on('connection', (socket) => {
    socket.once('message', (frame: Buffer) => {
      if (Job.parse(deserialize(frame)).data.look) {
        send(socket, { type: 'pictured', pages: [1, 2, 3, 99] });

        return;
      }

      send(socket, { type: 'page', page: 1, jpeg: JPEG });
      send(socket, { type: 'page', page: 1, jpeg: JPEG });
    });
  });
  await once(server, 'listening');
  config.compute.url = `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`;

  try {
    expect(await read([1, 2, 3])).toEqual({ pages: [1], unread: [2, 3] });
  } finally {
    config.compute.url = undefined;
    server.close();
  }
});

it('writes page numbers as a person does', () => {
  expect(pageList([3])).toBe('3');
  expect(pageList([1, 2, 3, 5, 9, 10])).toBe('1–3, 5, 9–10');

  const odd = Array.from({ length: 500 }, (_, index) => index * 2 + 1);

  expect(shortPageList(odd)).toBe('1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, …');
});
