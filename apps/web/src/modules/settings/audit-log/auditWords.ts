import { i18n } from '~/i18n';
import { en } from './auditWords.en';
import { mn } from './auditWords.mn';

/*
 * The audit log's sentences, loaded with its page. English names only what the sentences can't
 * read from an action itself; Mongolian names every action core records.
 */
i18n.addResourceBundle('en', 'audit', en, true, false);

i18n.addResourceBundle('mn', 'audit', mn, true, false);

/** The words in one language: `say` for a sentence, `find` for one that may not be there. */
export const auditWords = (language: string) => {
  const t = i18n.getFixedT(language, 'audit');

  return {
    say: (key: string, values: Record<string, string | number> = {}) => t(key, values),
    find: (key: string, otherwise = '') => t(key, { defaultValue: otherwise }),
  };
};

export type AuditWords = ReturnType<typeof auditWords>;
