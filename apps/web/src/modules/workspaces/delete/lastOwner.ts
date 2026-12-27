import { atom } from 'jotai';

/** The only owner of this workspace asked to leave it: `LastOwner` shows the two ways there are. */
export interface Leaving {
  orgId: string;
  name: string;
  logoUrl: string | null;
  /** Somebody else works in it, and its team page opens: a closed one's doesn't. */
  canMakeOwner: boolean;
  /** Where people delete workspaces themselves. */
  canDelete: boolean;
}

export const lastOwnerState = atom<Leaving | null>(null);
