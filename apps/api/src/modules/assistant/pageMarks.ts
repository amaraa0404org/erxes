/** Where the text of a PDF comes to a page that has little or none of its own. */
export const pageMark = (page: number) => `\uE000${page}\uE001`;

/** A mark, or what is left of one at the end of a text that was cut there. */
const MARKS = /\uE000(?:(\d+)\uE001|\d*$)/g;

/** The text with each mark replaced by what `labelOf` says of its page. */
export const withPageLabels = (text: string, labelOf: (page: number) => string) =>
  text.replace(MARKS, (_mark, page: string | undefined) => (page ? labelOf(Number(page)) : ''));

export const withoutPageMarks = (text: string) => withPageLabels(text, () => '').trim();

const LISTED_RUNS = 12;

/** Page numbers as a person writes them: "3, 9–20". Past `most` runs it ends in "…". */
export const pageList = (pages: readonly number[], most = Infinity) => {
  const runs = pages.reduce<{ from: number; to: number }[]>((found, page) => {
    const last = found.at(-1);

    if (last?.to === page - 1) last.to = page;
    else found.push({ from: page, to: page });

    return found;
  }, []);

  return [
    ...runs.slice(0, most).map(({ from, to }) => (from === to ? String(from) : `${from}–${to}`)),
    ...(runs.length > most ? ['…'] : []),
  ].join(', ');
};

/** As `pageList`, short enough to show beside a file's name. */
export const shortPageList = (pages: readonly number[]) => pageList(pages, LISTED_RUNS);
