import type { ApiReferenceConfiguration } from '@scalar/api-reference';
import { z } from 'zod';

/** A language's words for the API reference; what it lacks shows in the contract's English. */
export interface ReferenceWords {
  /** The endpoints' names and descriptions, by their English text. */
  texts: Record<string, string>;
  /** The viewer's own labels. */
  localization: NonNullable<ApiReferenceConfiguration['localization']>;
  /** Core's documents, by audience: their title and introduction. */
  info: Record<'member' | 'portal', { title: string; description: string }>;
  /** The sections core files endpoints under, by their English name. */
  sections: Record<string, string>;
}

/** The languages besides English, each in a chunk of its own. */
const LANGUAGES: Record<string, () => Promise<ReferenceWords>> = {
  mn: async () => (await import('./referenceWords.mn')).MONGOLIAN,
};

export const loadReferenceWords = async (language: string) =>
  (await LANGUAGES[language]?.()) ?? null;

const Operation = z.looseObject({ tags: z.array(z.string()).optional() });

const ApiDocument = z.looseObject({
  info: z.looseObject({}),
  paths: z.record(z.string(), z.record(z.string(), Operation)),
});

const TEXT_KEYS = new Set(['summary', 'description']);

/** `node` with every summary and description that `texts` has replaced, at any depth. */
const translate = (node: unknown, texts: ReferenceWords['texts']): unknown => {
  if (Array.isArray(node)) return node.map((item) => translate(item, texts));

  if (typeof node !== 'object' || node === null) return node;

  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      typeof value === 'string' && TEXT_KEYS.has(key)
        ? (texts[value] ?? value)
        : translate(value, texts),
    ]),
  );
};

/** Core's document for `audience` in `words`' language. */
export const loadTranslatedDocument = async (
  url: string,
  audience: 'member' | 'portal',
  words: ReferenceWords,
) => {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`${url} answered ${response.status}`);

  const document = ApiDocument.parse(translate(await response.json(), words.texts));

  const sections = new Set(
    Object.values(document.paths).flatMap((methods) =>
      Object.values(methods).flatMap(({ tags }) => tags ?? []),
    ),
  );

  return {
    ...document,
    info: { ...document.info, ...words.info[audience] },
    tags: [...sections].map((name) => ({ name, 'x-displayName': words.sections[name] ?? name })),
  };
};
