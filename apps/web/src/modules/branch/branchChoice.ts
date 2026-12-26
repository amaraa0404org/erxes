import { stored } from 'erxes-ui';
import { useAtom } from 'jotai';
import { createParser, useQueryState } from 'nuqs';
import { z } from 'zod';
import { BRANCH_PARAM } from './branchAddress';

/** All branches, in the address: a shared link says so too. */
const ALL = 'all';

const BranchId = z.string().regex(/^[\w-]{1,100}$/);

/** The branch picked last on this device, in this workspace; null for all. */
const branchState = stored({ key: 'erxes:branch', schema: BranchId.nullable(), initial: null });

const branchParser = createParser({
  parse: (text) => BranchId.safeParse(text).data ?? null,
  serialize: String,
}).withOptions({ history: 'replace' });

/** The branch picked in the top bar: the address's, which a shared link brings, else this device's. */
export const useBranchChoice = () => {
  const [address, setAddress] = useQueryState(BRANCH_PARAM, branchParser);
  const [kept, setKept] = useAtom(branchState);
  const picked = address === null ? kept : address === ALL ? null : address;

  return {
    picked,
    choose: (branchId: string | null) => {
      setKept(branchId);

      if (address !== null) void setAddress(branchId ?? ALL);
    },
    /** Puts the choice in the address of a screen that follows it, and a link's on this device. */
    settle: () => {
      if (address === null) void setAddress(picked ?? ALL);
      else if (kept !== picked) setKept(picked);
    },
  };
};
