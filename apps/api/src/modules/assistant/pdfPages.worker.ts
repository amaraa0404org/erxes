import { PDFiumLibrary } from '@hyzyla/pdfium';
import encode, { init } from '@jsquash/jpeg/encode.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type Port, serveThread, type WorkerProgram } from '../../compute/port.ts';
import { inOrder } from '../../lib/sequence.ts';

const Pages = z.array(z.int().min(1));

/** Pages are counted from 1. */
const PdfPagesJob = z.union([
  /** Which of these pages, which have little or no text, have something else on them? */
  z.object({ bytes: z.instanceof(Uint8Array), look: Pages }),
  z.object({ bytes: z.instanceof(Uint8Array), draw: Pages }),
]);

export type PdfPagesJob = z.infer<typeof PdfPagesJob>;

export type FromPdfPages =
  | { type: 'pictured'; pages: number[] }
  /** A page as a JPEG, or null when nothing of it could be drawn. */
  | { type: 'page'; page: number; jpeg: Uint8Array | null }
  | { type: 'done' };

export interface DrawingCode {
  pdfium: WebAssembly.Module;
  jpeg: WebAssembly.Module;
}

/**
 * The longest side Anthropic takes once a chat holds more than 20 images. An A4 page is then drawn at
 * 170 dpi: small print is readable, and models read no finer.
 */
const PAGE_EDGE = 2000;

/** Baseline, the kind of JPEG every reader takes: this quality alone may leave it. */
const JPEG = { quality: 60, baseline: true, progressive: false };

/** Enough to tell an empty page. */
const GLANCE_EDGE = 200;

/** A picture that unpacks to more than this ends the drawing, not the server it runs on. */
const PDFIUM_MAX_BYTES = 384 * 1024 * 1024;

const compiled = async (file: string) =>
  WebAssembly.compile(await readFile(fileURLToPath(import.meta.resolve(file))));

const drawingCode = async (): Promise<DrawingCode> => {
  const [pdfium, jpeg] = await Promise.all([
    compiled('@hyzyla/pdfium/pdfium.wasm'),
    compiled('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
  ]);

  return { pdfium, jpeg };
};

const GrowMemory = z.custom<(bytes: number) => number>((value) => typeof value === 'function');

const withinLimit = (imports: WebAssembly.Imports): WebAssembly.Imports => {
  const grow = GrowMemory.parse(imports['env']?.['emscripten_resize_heap']);

  return {
    ...imports,
    env: {
      ...imports['env'],
      emscripten_resize_heap: (bytes: number) => (bytes > PDFIUM_MAX_BYTES ? 0 : grow(bytes)),
    },
  };
};

const instantiate =
  (code: WebAssembly.Module, importsOf = (imports: WebAssembly.Imports) => imports) =>
  (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
    const instance = new WebAssembly.Instance(code, importsOf(imports));

    done(instance);

    return instance.exports;
  };

/** Puts the page on white paper; false when nothing was drawn on it. */
const onPaper = (pixels: Uint8ClampedArray) => {
  let drawn = false;

  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3] ?? 0;

    if (alpha > 0) drawn = true;

    if (alpha === 255) continue;

    for (let channel = at; channel < at + 3; channel += 1) {
      pixels[channel] = ((pixels[channel] ?? 0) * alpha) / 255 + 255 - alpha;
    }

    pixels[at + 3] = 255;
  }

  return drawn;
};

type Pdf = Awaited<ReturnType<PDFiumLibrary['loadDocument']>>;

type Page = ReturnType<Pdf['getPage']>;

const render = async (page: Page, edge: number) => {
  const { originalWidth, originalHeight } = page.getOriginalSize();

  const { data, width, height } = await page.render({
    scale: edge / Math.max(originalWidth, originalHeight),
    transparent: true,
  });

  const pixels = new Uint8ClampedArray(data);

  return { pixels, width, height, drawn: onPaper(pixels) };
};

/** Whether a page shows more than the text it has: a picture, a drawing, letters no one can copy. */
const isPictured = async (pdf: Pdf, number: number) => {
  const page = pdf.getPage(number - 1);

  try {
    if (page.getText().trim()) return [...page.objects()].some(({ type }) => type !== 'text');

    return page.getObjectCount() > 0 || (await render(page, GLANCE_EDGE)).drawn;
  } catch {
    return true;
  } finally {
    page.close();
  }
};

const drawPage = async (pdf: Pdf, number: number) => {
  const page = pdf.getPage(number - 1);

  try {
    const { pixels, width, height, drawn } = await render(page, PAGE_EDGE);

    // PDFium leaves out a picture it can't read, without a word.
    if (!drawn) return null;

    const image = { data: pixels, width, height, colorSpace: 'srgb' as const };

    return new Uint8Array(await encode(image, JPEG));
  } catch {
    return null;
  } finally {
    page.close();
  }
};

const run = async ({ data, send }: Port, code?: DrawingCode) => {
  const job = PdfPagesJob.parse(data);
  const tell = (message: FromPdfPages) => send(message);
  const { pdfium, jpeg } = code ?? (await drawingCode());
  const library = await PDFiumLibrary.init({ instantiateWasm: instantiate(pdfium, withinLimit) });

  await init({ instantiateWasm: instantiate(jpeg) });

  const pdf = await library.loadDocument(job.bytes);

  // One after another: a page takes up to 100 MB while it is drawn.
  if ('look' in job) {
    const pages: number[] = [];

    await inOrder(job.look, async (page) => {
      if (await isPictured(pdf, page)) pages.push(page);
    });
    tell({ type: 'pictured', pages });
  } else {
    await inOrder(job.draw, async (page) =>
      tell({ type: 'page', page, jpeg: await drawPage(pdf, page) }),
    );
  }

  tell({ type: 'done' });
};

/**
 * Finds a PDF's pages that need a picture, or draws them, each sent as soon as it is done, so what
 * breaks later costs none of them.
 * Node reads the drawing code from its files; a Worker may compile none, and passes it compiled.
 */
export const drawing =
  (code?: DrawingCode): WorkerProgram =>
  (port) =>
    run(port, code);

serveThread(drawing());
