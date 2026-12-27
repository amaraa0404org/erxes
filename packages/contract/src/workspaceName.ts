const asTyped = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Whether `typed` names the workspace, whatever its capitals and spaces: what deleting it asks. */
export const isSameName = (typed: string, name: string) => asTyped(typed) === asTyped(name);
