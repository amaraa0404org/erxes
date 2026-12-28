import { NotificationText } from '@erxes/core-contract';
import type { LANGUAGES } from '@erxes/core-db/enums';
import { type Db, type notifications, plugins } from '@erxes/core-db';
import { inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { unique } from '~/lib/contacts';

export type Language = (typeof LANGUAGES)[number];

type NotificationRow = typeof notifications.$inferSelect;

const Words = z.record(z.string(), z.string());

/**
 * The plugins `names`: title and icon, and in `language` the translations of `texts` alone, since a
 * manifest may carry thousands.
 */
export const pluginsNamed = async (
  client: Db,
  names: string[],
  { language, texts = [] }: { language?: Language; texts?: string[] },
) => {
  if (!names.length) return new Map<string, never>();

  const { manifest } = plugins;
  const title = sql<string>`coalesce(${manifest}->>'title', ${plugins.name})`;

  const rows = await client
    .select({
      name: plugins.name,
      title,
      icon: sql<
        string | null
      >`coalesce(${manifest} #>> '{frame,pages,0,icon}', ${manifest} #>> '{objects,0,icon}')`,
      words: sql<unknown>`(select jsonb_object_agg(word.key, word.value)
        from jsonb_each(${manifest} -> 'translations' -> ${language ?? ''}::text) word
        where word.key = ${title} or word.key in (select jsonb_array_elements_text(${JSON.stringify(texts)}::jsonb)))`,
    })
    .from(plugins)
    .where(inArray(plugins.name, names));

  return new Map(
    rows.map((row) => {
      const words = Words.safeParse(row.words).data ?? {};

      return [row.name, { title: words[row.title] ?? row.title, icon: row.icon, words }];
    }),
  );
};

const VALUE = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/** The translated words with the notification's values in place, or null without a translation. */
const said = (
  words: Record<string, string>,
  template: string | undefined,
  values: NotificationText['values'],
) => {
  const translated = template === undefined ? undefined : words[template];

  return translated?.replace(VALUE, (_match, name: string) => String(values[name] ?? '')) ?? null;
};

/**
 * Each notification with the plugin that sent it, whose text is in the person's `language` when it
 * came with a translation (`data.text`).
 */
export const withPlugins = async <Row extends NotificationRow>(
  client: Db,
  rows: Row[],
  language?: Language,
) => {
  const texts = new Map(
    rows.map((row) => [row.id, NotificationText.safeParse(row.data['text']).data]),
  );

  const pluginOf = await pluginsNamed(
    client,
    unique(rows.map((row) => row.source)).filter((source) => source !== 'core'),
    { language, texts: unique([...texts.values()].flatMap((text) => [text?.title, text?.body])) },
  );

  return rows.map((row) => {
    const plugin = pluginOf.get(row.source);
    const text = texts.get(row.id);
    const words = plugin?.words ?? {};

    return {
      ...row,
      title: said(words, text?.title, text?.values ?? {}) ?? row.title,
      body: said(words, text?.body, text?.values ?? {}) ?? row.body,
      pluginName: row.source === 'core' ? null : (plugin?.title ?? row.source),
      pluginIcon: plugin?.icon ?? null,
    };
  });
};
