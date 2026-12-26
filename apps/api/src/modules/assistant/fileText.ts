import {
  type AssistantAttachment,
  AssistantFileType,
  AssistantImageType,
  assistantFileLimitMb,
  type FileText,
} from '@erxes/core-contract';
import type { ModelRef } from '@earendil-works/pi-durable';
import { caller, withOrg } from '@erxes/core-db';
import { perHost } from '@erxes/core-db/host';
import { fail } from '~/http/errors';
import { workerGate } from '~/lib/workers';
import type { UsedBy } from '~/modules/agents/agent';
import { describeError } from '~/modules/apiTools/results';
import { readFileBytes, readyFile } from '~/modules/files/files.service';
import { MB, READ_TIMEOUT_MS, readOne } from './attachments';
import { DocumentTextError } from './documentText';
import { ocrPages, type PageText } from './ocrPdf';
import { pageList, withoutPageMarks, withPageLabels } from './pageMarks';
import { PDF_IMAGES_MAX, type PicturedPdf } from './pdfContent';

const TEXT_MAX = 2_000_000;

const SCANNED_MESSAGE = 'The PDF has no text in it: its pages are probably scanned';

const unreadNote = (unread: readonly number[]) =>
  unread.length ? `[Not read: pages ${pageList(unread)}]\n\n` : '';

const fileReads = workerGate(2, 8);

const unreadable = (error: unknown) =>
  error instanceof DocumentTextError
    ? fail(error.busy ? 'FILE_BUSY' : 'FILE_UNREADABLE', error.message)
    : error;

const callerUsedBy = (): UsedBy => {
  const who = caller();

  if (who.type === 'plugin') {
    return { source: 'plugin_agent', plugin: who.plugin, agentKey: 'files-ocr', userId: null };
  }

  if (who.type === 'user') return { source: 'assistant', userId: who.userId };

  return { source: 'plugin_agent', plugin: 'core', agentKey: 'files-ocr', userId: null };
};

const readContent = async (orgId: string, file: AssistantAttachment) => {
  if (
    !AssistantFileType.safeParse(file.contentType).success ||
    AssistantImageType.safeParse(file.contentType).success
  ) {
    throw fail(
      'FILE_NOT_TEXT',
      'Only PDF, Word, Excel, CSV, JSON, Markdown and text files can be read',
    );
  }

  const maxSizeMb = assistantFileLimitMb(file.contentType);

  if (file.size > maxSizeMb * MB) {
    throw fail('FILE_TOO_LARGE', `Files up to ${maxSizeMb} MB can be read`, { maxSizeMb });
  }

  if ((await fileReads.acquire(AbortSignal.timeout(READ_TIMEOUT_MS))) !== 'granted') {
    throw fail('FILE_BUSY', 'Other files are being read; try again in a moment');
  }

  const bytes = readFileBytes(orgId, file.id);

  const settled = bytes.then(
    () => undefined,
    () => undefined,
  );

  try {
    return await readOne(file, bytes, { maxChars: TEXT_MAX, outline: false });
  } catch (error) {
    throw unreadable(error);
  } finally {
    void settled.then(fileReads.release);
  }
};

/** Who reads a file's text: `stopped` aborts with the asking run, `runsOn` gives that run's model. */
interface TextReader {
  usedBy?: UsedBy | undefined;
  stopped?: AbortSignal | undefined;
  runsOn?: (() => Promise<ModelRef | undefined>) | undefined;
}

const pageText = (page: number, { text, whole }: PageText) =>
  `[Page ${page}]\n${text}${whole ? '' : `\n[The rest of page ${page} was not read]`}`;

/** The PDF's text with what the model read of its images in their places. */
const joined = (pdf: PicturedPdf, read: Map<number, PageText>) => {
  const only = pdf.images.length + pdf.unread.length === 1 && !withoutPageMarks(pdf.text);
  const [first] = read.values();

  if (only && first?.whole) return first.text;

  const unread = [
    ...pdf.unread,
    ...pdf.images.flatMap(({ page }) => (read.has(page) ? [] : [page])),
  ].toSorted((a, b) => a - b);

  const missing = new Set(unread);

  const text = withPageLabels(pdf.text, (page) => {
    const found = read.get(page);

    if (found) return pageText(page, found);

    return missing.has(page) ? `[Page ${page} was not read]` : '';
  });

  return `${unreadNote(unread)}${text.trim()}`;
};

/** The last scans read: an agent reads a long one in parts, and each would pay for all of it. */
const SCANS_KEPT = 8;

const scansRead = perHost(() => new Map<string, FileText>());

const readScan = async (
  orgId: string,
  file: AssistantAttachment,
  pdf: PicturedPdf,
  { usedBy = callerUsedBy(), stopped, runsOn }: TextReader,
): Promise<FileText> => {
  const read = await ocrPages(orgId, pdf.images, {
    usedBy,
    stopped,
    runsOn: await runsOn?.(),
    usageKey: `ocr:${file.id}`,
  });

  if (!read.size && !withoutPageMarks(pdf.text)) throw fail('FILE_UNREADABLE', SCANNED_MESSAGE);

  const text = joined(pdf, read);
  const whole = read.size === pdf.images.length && [...read.values()].every((page) => page.whole);

  const answer = {
    name: file.name,
    text: text.slice(0, TEXT_MAX),
    truncated: pdf.truncated || !whole || pdf.unread.length > 0 || text.length > TEXT_MAX,
  };

  // A page that failed may be read the next time; one past the first twenty never is.
  const settled = pdf.unread.length === 0 || pdf.images.length === PDF_IMAGES_MAX;

  if (whole && settled) {
    const kept = scansRead.get();

    kept.set(file.id, answer);
    [...kept.keys()].slice(0, -SCANS_KEPT).forEach((id) => kept.delete(id));
  }

  return answer;
};

const readText = async (
  orgId: string,
  file: AssistantAttachment,
  reader: TextReader = {},
): Promise<FileText> => {
  const kept = scansRead.get().get(file.id);

  if (kept) return kept;

  const content = await readContent(orgId, file);

  if (content.kind === 'pictured-pdf') return readScan(orgId, file, content, reader);

  if (content.kind === 'image') throw fail('FILE_UNREADABLE', SCANNED_MESSAGE);

  return { name: file.name, text: content.text, truncated: content.cut !== null };
};

export const fileText = async (orgId: string, id: string) =>
  readText(orgId, await withOrg(orgId, (tx) => readyFile(tx, id)));

/** The text of a file the caller may read, or why it has none, as an agent's tool answers it. */
export const heldFileText = (orgId: string, file: AssistantAttachment, reader: TextReader) =>
  readText(orgId, file, reader).catch(describeError);
