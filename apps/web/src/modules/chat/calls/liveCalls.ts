import type { ChatCall } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { atom, useAtomValue } from 'jotai';
import { liveOptions } from '~/lib/live';
import type { CallSession } from './callSession';

// Every page starts with this module: what a call needs besides comes with the call.

/** The call this tab is in, and its sound and picture. */
export interface CurrentCall {
  call: ChatCall;
  session: CallSession;
}

export const currentCallState = atom<CurrentCall | null>(null);

export const useCurrentCall = () => useAtomValue(currentCallState);

/** Calls ringing or going on in the member's conversations. */
export const useLiveCalls = () =>
  useQuery(orpc.chatCalls.live.queryOptions({ ...liveOptions(['chat']) }));
