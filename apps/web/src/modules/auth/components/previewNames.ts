import { atom } from 'jotai';

/** What the person has typed so far, for the picture beside the form to show as theirs. */
export const previewNamesState = atom({ person: '', workspace: '' });
