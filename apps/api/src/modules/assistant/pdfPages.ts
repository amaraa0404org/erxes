import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { FromPdfPages, PdfPagesJob } from './pdfPages.worker';
import { runWorker } from '~/lib/runWorker';
import { repeatWhile } from '~/lib/sequence';
import { inReadingTurn } from './documentText';

/** A page takes a second; a busy server may take many times that before a page is given up. */
const DRAW_TIMEOUT_MS = 90_000;

/** So many runners draw one PDF side by side. */
const RUNNERS = 2;

const TRIES = 2;

const RETRY_MS = 500;

const WORKER_HEAP_MB = 384;

const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pictured'), pages: z.array(z.int().min(1)) }),
  z.object({
    type: z.literal('page'),
    page: z.int().min(1),
    jpeg: z.instanceof(Uint8Array).nullable(),
  }),
  z.object({ type: z.literal('done') }),
]) satisfies z.ZodType<FromPdfPages>;

export interface PageImage {
  page: number;
  mimeType: 'image/jpeg';
  data: string;
}

export interface PdfPages {
  images: PageImage[];
  /** The pages that need an image and have none, counted from 1. */
  unread: number[];
  /** Whether the time ran out before every page had its turn. */
  late: boolean;
}

/**
 * Runs `job` in runners of its own until `isDone`: again after one broke, and again as long as none
 * was free. `gaveUp` hears of the second time a runner broke without `take` hearing anything new.
 */
const persist = async (
  signal: AbortSignal,
  {
    job,
    take,
    isDone,
    gaveUp,
  }: {
    job: () => PdfPagesJob;
    /** Whether the message was news. */
    take: (message: FromPdfPages) => boolean;
    isDone: () => boolean;
    gaveUp: () => void;
  },
) => {
  let tries = 0;

  await repeatWhile(Infinity, async () => {
    if (isDone()) return false;

    const { ended } = await runWorker(
      'pdfPages.worker',
      { data: job(), heapMb: WORKER_HEAP_MB, signal },
      (sent) => {
        const message = Message.safeParse(sent).data;

        // What a runner doesn't send ends it.
        if (!message || message.type === 'done' || !take(message)) return true;

        tries = 0;

        return isDone() ? true : undefined;
      },
    );

    if (ended === 'aborted' || signal.aborted) return false;

    // No runner was free: nothing was tried, so no page is to blame.
    if (ended === 'busy') {
      await sleep(RETRY_MS);

      return true;
    }

    if (isDone()) return false;

    tries += 1;

    if (tries < TRIES) return true;

    tries = 0;
    gaveUp();

    return true;
  });
};

/** Those of the `bare` pages with something to see on them; all of them when that can't be told. */
const picturedPages = async (bytes: PdfPagesJob['bytes'], bare: number[], signal: AbortSignal) => {
  let pictured: number[] | undefined;

  await persist(signal, {
    job: () => ({ bytes, look: bare }),
    take: (message) => {
      if (message.type !== 'pictured') return false;

      const found = new Set(message.pages);

      pictured = bare.filter((page) => found.has(page));

      return true;
    },
    isDone: () => pictured !== undefined,
    gaveUp: () => {
      pictured = bare;
    },
  });

  return pictured ?? bare;
};

/** Draws the pages in their order; one a runner breaks on twice is left out. */
const drawPages = async (bytes: PdfPagesJob['bytes'], pages: number[], signal: AbortSignal) => {
  const left = [...pages];
  const images: PageImage[] = [];

  await persist(signal, {
    job: () => ({ bytes, draw: [...left] }),
    take: (message) => {
      if (message.type !== 'page' || message.page !== left[0]) return false;

      left.shift();

      if (message.jpeg) {
        images.push({
          page: message.page,
          mimeType: 'image/jpeg',
          data: Buffer.from(message.jpeg).toString('base64'),
        });
      }

      return true;
    },
    isDone: () => left.length === 0,
    gaveUp: () => {
      left.shift();
    },
  });

  return images;
};

/**
 * Images of the first `most` of a PDF's `bare` pages, those with little or no text, that have
 * something else on them. The others that do are named in `unread`, so none is left out in silence.
 */
export const pdfPages = async (body: Buffer, bare: number[], most: number): Promise<PdfPages> => {
  const signal = AbortSignal.timeout(DRAW_TIMEOUT_MS);
  const bytes = new Uint8Array(body);

  return inReadingTurn(signal, async () => {
    const pictured = await picturedPages(bytes, bare, signal);
    const chosen = pictured.slice(0, most);

    const drawn = await Promise.all(
      Array.from({ length: RUNNERS }, (_, runner) =>
        drawPages(
          bytes,
          chosen.filter((_page, index) => index % RUNNERS === runner),
          signal,
        ),
      ),
    );

    const images = drawn.flat().toSorted((a, b) => a.page - b.page);
    const withImage = new Set(images.map(({ page }) => page));

    return {
      images,
      unread: pictured.filter((page) => !withImage.has(page)),
      late: signal.aborted,
    };
  });
};
