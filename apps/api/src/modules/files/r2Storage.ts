import type { ReadableStream } from 'node:stream/web';
import { inOrder } from '~/lib/sequence';
import { signedLinks } from './grants';
import type { ServedStorage } from './storage';

interface BucketObject {
  key: string;
  size: number;
  etag: string;
  uploaded: Date;
}

interface BucketBody extends BucketObject {
  body: ReadableStream<Uint8Array>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

interface PutOptions {
  onlyIf?: { etagDoesNotMatch: string };
  httpMetadata?: { contentType: string };
}

/** The part of a Worker's R2 binding core uses. */
export interface FileBucket {
  head: (key: string) => Promise<BucketObject | null>;
  /** With `onlyIf` not met, the object comes without its `body`. */
  get: (
    key: string,
    options?: { onlyIf: { etagMatches: string } },
  ) => Promise<BucketBody | BucketObject | null>;
  /** Null when `onlyIf` isn't met. */
  put: (
    key: string,
    value: ReadableStream<Uint8Array> | Uint8Array,
    options?: PutOptions,
  ) => Promise<BucketObject | null>;
  delete: (keys: string | string[]) => Promise<void>;
  list: (options: {
    prefix: string;
    cursor?: string;
  }) => Promise<{ objects: BucketObject[]; truncated: boolean; cursor?: string }>;
}

/** Only where nothing is stored yet. */
const ABSENT = { etagDoesNotMatch: '*' };

/** R2 takes a stream only with its length known; one of another length fails the write. */
const ofLength = (body: ReadableStream<unknown>, size: number) =>
  body.pipeThrough(new FixedLengthStream(size));

/**
 * The R2 bucket bound to core's Worker. It has no keys to sign links with, so browsers upload and
 * download through core's own signed links, as with the local disk.
 */
export const r2Storage = (bucket: FileBucket): ServedStorage => {
  const bodyOf = async (key: string) => {
    const object = await bucket.get(key);

    return object && 'body' in object ? object : null;
  };

  return {
    ...signedLinks,
    async stat(key) {
      const object = await bucket.head(key);

      return object && { size: object.size, etag: object.etag };
    },
    async promote(from, to, seen) {
      // Exactly the bytes that were checked: a later PUT to the upload link changes the ETag.
      const object = await bucket.get(from, { onlyIf: { etagMatches: seen.etag ?? '' } });

      if (!object || !('body' in object)) {
        throw new Error('the upload changed while it was being checked');
      }

      const stored = await bucket.put(to, ofLength(object.body, object.size), { onlyIf: ABSENT });

      if (!stored) throw new Error(`storage object ${to} already exists`);

      await bucket.delete(from);
    },
    remove: (key) => bucket.delete(key),
    async read(key) {
      const object = await bodyOf(key);

      if (!object) throw new Error(`no storage object ${key}`);

      return Buffer.from(await object.arrayBuffer());
    },
    async write(key, body, contentType) {
      const stored = await bucket.put(key, body, { onlyIf: ABSENT, httpMetadata: { contentType } });

      // Never over an existing object (core's keys are unique).
      if (!stored) throw new Error(`storage object ${key} already exists`);
    },
    async receive(key, body, size) {
      try {
        const stored = await bucket.put(key, ofLength(body, size), { onlyIf: ABSENT });

        return stored ? 'stored' : 'exists';
      } catch {
        // Cut off, or not the length declared.
        return 'incomplete';
      }
    },
    open: async (key) => (await bodyOf(key))?.body ?? null,
    async sweepUploads(olderThanMs) {
      const before = Date.now() - olderThanMs;

      const sweep = async (cursor?: string): Promise<number> => {
        const page = await bucket.list({ prefix: 'uploads/', ...(cursor ? { cursor } : {}) });
        const old = page.objects.filter((object) => object.uploaded.getTime() < before);

        await inOrder(old, (object) => bucket.delete(object.key));

        return old.length + (page.truncated && page.cursor ? await sweep(page.cursor) : 0);
      };

      return sweep();
    },
  };
};
