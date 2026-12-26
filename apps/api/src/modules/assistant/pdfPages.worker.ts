import { PDFiumLibrary } from '@hyzyla/pdfium';
import encode, { init } from '@jsquash/jpeg/encode.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type Port, serveThread, type WorkerProgram } from '../../compute/port.ts';
import { inOrder } from '../../lib/sequence.ts';

const PdfPagesJob = z.object({
  bytes: z.instanceof(Uint8Array),
  /** Counted from 1. */
  from: z.int().min(1),
  to: z.int().min(1),
});

export type PdfPagesJob = z.infer<typeof PdfPagesJob>;

export type FromPdfPages =
  | { type: 'opened'; pages: number }
  /** A page as a JPEG, or null when nothing of it could be drawn. */
  | { type: 'page'; page: number; jpeg: Uint8Array | null }
  | { type: 'done' };

export interface DrawingCode {
  pdfium: WebAssembly.Module;
  jpeg: WebAssembly.Module;
}

/** An A4 page at about 190 dpi: small print is readable, and a model reads no finer. */
const PAGE_PIXELS = 3_500_000;

/** The longest side the models take, for a page as long as a till receipt. */
const PAGE_EDGE = 7900;

const JPEG_QUALITY = 75;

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

const drawPage = async (pdf: Pdf, number: number) => {
  const page = pdf.getPage(number - 1);

  try {
    const { originalWidth, originalHeight } = page.getOriginalSize();

    const { data, width, height } = await page.render({
      scale: Math.min(
        Math.sqrt(PAGE_PIXELS / (originalWidth * originalHeight)),
        PAGE_EDGE / Math.max(originalWidth, originalHeight),
      ),
      transparent: true,
    });

    const pixels = new Uint8ClampedArray(data);

    // PDFium leaves out a picture it can't read, without a word. An empty page has nothing to draw.
    if (!onPaper(pixels) && page.getObjectCount() > 0) return null;

    const image = { data: pixels, width, height, colorSpace: 'srgb' as const };

    return new Uint8Array(await encode(image, { quality: JPEG_QUALITY, progressive: false }));
  } catch {
    return null;
  } finally {
    page.close();
  }
};

const run = async ({ data, send }: Port, code?: DrawingCode) => {
  const { bytes, from, to } = PdfPagesJob.parse(data);
  const tell = (message: FromPdfPages) => send(message);
  const { pdfium, jpeg } = code ?? (await drawingCode());
  const library = await PDFiumLibrary.init({ instantiateWasm: instantiate(pdfium, withinLimit) });

  await init({ instantiateWasm: instantiate(jpeg) });

  const pdf = await library.loadDocument(bytes);
  const pages = pdf.getPageCount();

  tell({ type: 'opened', pages });

  const last = Math.min(to, pages);

  // One after another: a page takes up to 100 MB while it is drawn.
  await inOrder(
    Array.from({ length: Math.max(0, last - from + 1) }, (_, index) => from + index),
    async (page) => tell({ type: 'page', page, jpeg: await drawPage(pdf, page) }),
  );

  tell({ type: 'done' });
};

/**
 * Draws a PDF's pages, each sent as soon as it is done, so what breaks later costs none of them.
 * Node reads the drawing code from its files; a Worker may compile none, and passes it compiled.
 */
export const drawing =
  (code?: DrawingCode): WorkerProgram =>
  (port) =>
    run(port, code);

serveThread(drawing());
