import { once } from 'node:events';
import { deserialize } from 'node:v8';
import { type WebSocket, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { frameOf } from '~/compute/protocol';
import { config } from '~/config';
import { pageList, pdfPages } from '~/modules/assistant/pdfPages';
import type { FromPdfPages } from '~/modules/assistant/pdfPages.worker';

const Job = z.object({ data: z.object({ from: z.int() }) });

const JPEG = new Uint8Array([255, 216, 255]);

const runners: WebSocketServer[] = [];

const send = (socket: WebSocket, message: FromPdfPages) =>
  socket.send(frameOf({ type: 'message', message }));

/**
 * A compute runner for a PDF of five pages, which breaks on the page `breaksOn` names for its
 * first, second… job. Answers the page each job went on from.
 */
const runnerThat = async (breaksOn: (number | undefined)[]) => {
  const server = new WebSocketServer({ port: 0 });
  const from: number[] = [];

  runners.push(server);
  server.on('connection', (socket) => {
    socket.once('message', (frame: Buffer) => {
      const { data } = Job.parse(deserialize(frame));
      const broken = breaksOn[from.length];

      from.push(data.from);
      send(socket, { type: 'opened', pages: 5 });

      for (let page = data.from; page <= 5; page += 1) {
        if (page === broken) {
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

  return { from };
};

const read = async () => {
  const { images, unread } = await pdfPages(Buffer.from('%PDF-'));

  return { pages: images.map(({ page }) => page), unread };
};

describe('the pages of a scan, when their runner breaks', () => {
  afterEach(() => {
    config.compute.url = undefined;
    runners.splice(0).forEach((server) => server.close());
  });

  it('goes on in a new runner from the page it was at', async () => {
    const runner = await runnerThat([3]);

    expect(await read()).toEqual({ pages: [1, 2, 3, 4, 5], unread: [] });
    expect(runner.from).toEqual([1, 3]);
  });

  it('leaves out only the page that breaks it again', async () => {
    const runner = await runnerThat([3, 3]);

    expect(await read()).toEqual({ pages: [1, 2, 4, 5], unread: [3] });
    expect(runner.from).toEqual([1, 3, 4]);
  });

  it('waits for a busy runner, and blames no page', async () => {
    config.compute.url = 'http://127.0.0.1:1';

    const waiting = read();

    setTimeout(() => void runnerThat([]), 1200);

    expect(await waiting).toEqual({ pages: [1, 2, 3, 4, 5], unread: [] });
  });
});

it('takes only pages in their order from a runner someone took over', async () => {
  const server = new WebSocketServer({ port: 0 });

  server.on('connection', (socket) => {
    socket.once('message', () => {
      send(socket, { type: 'opened', pages: 3 });
      send(socket, { type: 'page', page: 1, jpeg: JPEG });
      send(socket, { type: 'page', page: 1, jpeg: JPEG });
    });
  });
  await once(server, 'listening');
  config.compute.url = `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`;

  try {
    expect(await read()).toEqual({ pages: [1], unread: [2, 3] });
  } finally {
    config.compute.url = undefined;
    server.close();
  }
});

it('writes page numbers as a person does', () => {
  expect(pageList([3])).toBe('3');
  expect(pageList([1, 2, 3, 5, 9, 10])).toBe('1–3, 5, 9–10');
});
