/** Settings that hold several keys. They need no other setting, so the Worker's route reads them too. */

/** Secrets set as one text, with commas, spaces or lines between them. */
export const secretsIn = (text = '') => text.split(/[\s,]+/).filter(Boolean);

const PEM_BLOCK = /-----BEGIN [A-Z ]+-----[\s\S]+?-----END [A-Z ]+-----/g;

/** The PEM keys in one text, its line ends real or written `\n`. */
export const pemKeysIn = (text = ''): string[] => text.replace(/\\n/g, '\n').match(PEM_BLOCK) ?? [];
