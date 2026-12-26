import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { FromPdfPages, PdfPagesJob } from './pdfPages.worker';
import { runWorker } from '~/lib/runWorker';
import { repeatWhile } from '~/lib/sequence';
import { BUSY, DocumentTextError, inReadingTurn, UNREADABLE } from './documentText';

const MAX_PAGES = 8;

/** A page takes a second; a busy server may take many times that before a page is given up. */
const DRAW_TIMEOUT_MS = 90_000;

const TRIES = 2;

const RETRY_MS = 500;

const WORKER_HEAP_MB = 384;

const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('opened'), pages: z.int().min(0).max(1_000_000) }),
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
  /** The pages that have no image, counted from 1. */
  unread: number[];
}

/** Page numbers as a person writes them: "3, 9–20". */
export const pageList = (pages: readonly number[]) =>
  pages
    .reduce<{ from: number; to: number }[]>((runs, page) => {
      const last = runs.at(-1);

      if (last?.to === page - 1) last.to = page;
      else runs.push({ from: page, to: page });

      return runs;
    }, [])
    .map(({ from, to }) => (from === to ? String(from) : `${from}–${to}`))
    .join(', ');

interface Drawn {
  /** How many pages the PDF has, once it was opened. */
  pages: number | undefined;
  images: PageImage[];
  /** The page to go on from. */
  next: number;
  /** How often drawing stopped at `next` before it was done. */
  tries: number;
}

/** Takes what the runner sent; true once it is done, or sends what a runner doesn't. */
const take = (drawn: Drawn, sent: unknown) => {
  const message = Message.safeParse(sent).data;

  if (!message || message.type === 'done') return true;

  if (message.type === 'opened') drawn.pages = message.pages;

  if (message.type === 'page') {
    if (message.page !== drawn.next || message.page > MAX_PAGES) return true;

    if (message.jpeg) {
      drawn.images.push({
        page: message.page,
        mimeType: 'image/jpeg',
        data: Buffer.from(message.jpeg).toString('base64'),
      });
    }

    drawn.next = message.page + 1;
    drawn.tries = 0;
  }

  return undefined;
};

/** Draws from `next` on, in a runner of its own; resolves to whether there is more to draw. */
const drawOn = async (bytes: PdfPagesJob['bytes'], drawn: Drawn, signal: AbortSignal) => {
  const { ended } = await runWorker(
    'pdfPages.worker',
    {
      data: { bytes, from: drawn.next, to: MAX_PAGES } satisfies PdfPagesJob,
      heapMb: WORKER_HEAP_MB,
      signal,
    },
    (message) => take(drawn, message),
  );

  if (ended === 'answer' || ended === 'aborted') return false;

  // No runner was free: nothing was tried, so no page is to blame.
  if (ended === 'busy') {
    await sleep(RETRY_MS);

    return !signal.aborted;
  }

  drawn.tries += 1;

  if (drawn.tries < TRIES) return true;

  if (drawn.pages === undefined) return false;

  drawn.next += 1;
  drawn.tries = 0;

  return drawn.next <= Math.min(MAX_PAGES, drawn.pages);
};

/**
 * The first pages of a PDF as images, for a scan: it has no text to read. A page a runner breaks on
 * is tried again in a new one, then left out, and the rest are drawn. Every page without an image is
 * named in `unread`.
 */
export const pdfPages = async (body: Buffer): Promise<PdfPages> => {
  const signal = AbortSignal.timeout(DRAW_TIMEOUT_MS);
  const bytes = new Uint8Array(body);
  const drawn: Drawn = { pages: undefined, images: [], next: 1, tries: 0 };

  await inReadingTurn(signal, async () => {
    await repeatWhile(Infinity, () => drawOn(bytes, drawn, signal));
  });

  if (!drawn.images.length) {
    throw signal.aborted ? new DocumentTextError(BUSY, true) : new DocumentTextError(UNREADABLE);
  }

  const withImage = new Set(drawn.images.map(({ page }) => page));

  return {
    images: drawn.images,
    unread: Array.from({ length: drawn.pages ?? 0 }, (_, index) => index + 1).filter(
      (page) => !withImage.has(page),
    ),
  };
};
