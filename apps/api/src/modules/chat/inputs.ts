import type { InputsOf } from '~/lib/inputs';

type Group = 'chat' | 'chatMessages' | 'chatBridges' | 'chatCategories';

/** Each chat procedure's input, by name. */
export type ChatInputs<G extends Group> = InputsOf<G>;
