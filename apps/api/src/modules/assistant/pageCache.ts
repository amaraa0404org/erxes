import type {
  Api,
  Model,
  ProviderStreams,
  StreamOptions,
  TranscriptContext,
} from '@earendil-works/pi-ai';

/** From so many pages on, they cost more than the instructions and tools sent with them. */
const MANY_IMAGES = 8;

const imagesIn = ({ messages }: TranscriptContext) =>
  messages.reduce((count, { content }) => {
    if (!Array.isArray(content)) return count;

    return count + content.filter((part) => part.type === 'image').length;
  }, 0);

/** Claude, at Anthropic or behind OpenRouter's format: it forgets a prompt after 5 minutes. */
const forgetsSoon = ({ api, provider, id }: Model<Api>) =>
  api === 'anthropic-messages' ||
  ((provider === 'openrouter' || provider === 'erxes') && id.startsWith('anthropic/'));

const kept = <T extends StreamOptions>(
  model: Model<Api>,
  context: TranscriptContext,
  options: T | undefined,
) =>
  options?.cacheRetention === undefined && forgetsSoon(model) && imagesIn(context) >= MANY_IMAGES
    ? { ...options, cacheRetention: 'long' as const }
    : options;

/**
 * Has Claude keep a chat with many scanned pages for an hour. Every message sends the pages again: a
 * kept page costs a twentieth, a forgotten one its full price. Keeping them for the hour costs 60%
 * more once, which the first question asked after 5 minutes earns back.
 */
export const keepingPages = (api: ProviderStreams): ProviderStreams => ({
  ...api,
  stream: (model, context, options) => api.stream(model, context, kept(model, context, options)),
  streamSimple: (model, context, options) =>
    api.streamSimple(model, context, kept(model, context, options)),
});
