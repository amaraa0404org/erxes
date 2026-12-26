import { ASSISTANT_DOCUMENT_FORMATS } from '@erxes/core-db/assistantEnums';
import { type OfficeContentNode, OfficeParser, type OfficeParserConfig } from 'officeparser';
import { z } from 'zod';
import { serveThread, type WorkerProgram } from '../../compute/port.ts';
import { pageMark } from './pageMarks.ts';

const DocumentJob = z.object({
  bytes: z.instanceof(Uint8Array),
  format: z.enum(ASSISTANT_DOCUMENT_FORMATS),
  maxChars: z.int().min(1),
});

export type DocumentJob = z.infer<typeof DocumentJob>;

export type DocumentFormat = DocumentJob['format'];

type DocumentResult =
  | {
      ok: true;
      text: string;
      truncated: boolean;
      /** The pages of a PDF with little or no text, each marked in `text` (`pageMark`). */
      bare: number[];
    }
  | { ok: false; code: string };

const LIMITS = {
  maxUncompressedBytes: 32 * 1024 * 1024,
  maxZipEntries: 2000,
  maxTableCells: 200_000,
  maxXmlElements: 250_000,
};

const configFor = (format: DocumentFormat): OfficeParserConfig => ({
  fileType: format,
  allowRemoteAssets: false,
  ocr: false,
  extractAttachments: false,
  includeRawContent: false,
  ignoreComments: true,
  ignoreNotes: true,
  decompressionLimits: LIMITS,
  pdfParserConfig: { separateProcess: false },
});

const codeOf = (error: unknown) => {
  if (typeof error !== 'object' || error === null || !('officeIssue' in error)) return 'UNREADABLE';

  const issue = error.officeIssue;

  return typeof issue === 'object' &&
    issue !== null &&
    'code' in issue &&
    typeof issue.code === 'string'
    ? issue.code
    : 'UNREADABLE';
};

/** A scan often has a line of text on it: a page number, a fax header, the id of an e-signature. */
const BARE_CHARS = 100;

const lettersOf = (text: string) => text.replaceAll(/\s/g, '').length;

const pageOf = (node: OfficeContentNode) =>
  node.type === 'page' ? node.metadata?.pageNumber : undefined;

const parseDocument = async ({ bytes, format, maxChars }: DocumentJob): Promise<DocumentResult> => {
  try {
    const ast = await OfficeParser.parseOffice(Buffer.from(bytes), configFor(format));
    const read = new Set(ast.content.map(pageOf));

    // The parser stops at a limit of its own; what it left is as bare as a scan.
    const bare = Array.from(
      { length: format === 'pdf' ? (ast.metadata.pages ?? 0) : 0 },
      (_, index) => index + 1,
    ).filter((page) => !read.has(page));

    const { value } = await ast.to(format === 'xlsx' ? 'csv' : 'text', {
      onNode: (node) => {
        const page = pageOf(node);

        if (page === undefined || lettersOf(node.text ?? '') >= BARE_CHARS) return undefined;

        bare.push(page);

        return `${pageMark(page)}\n${node.text ?? ''}\n`;
      },
    });

    const text = typeof value === 'string' ? value.trim() : '';

    return {
      ok: true,
      text: text.slice(0, maxChars),
      truncated: text.length > maxChars,
      bare: bare.toSorted((a, b) => a - b),
    };
  } catch (error) {
    return { ok: false, code: codeOf(error) };
  }
};

/** Reads a document's text. */
export const program: WorkerProgram = async (port) =>
  port.send(await parseDocument(DocumentJob.parse(port.data)));

serveThread(program);
