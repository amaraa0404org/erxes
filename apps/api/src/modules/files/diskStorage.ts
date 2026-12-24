import { createReadStream, createWriteStream } from 'node:fs';
import {
  link,
  mkdir,
  open,
  readdir,
  readFile,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '~/config';
import { randomUUID } from '~/lib/crypto';
import { inOrder } from '~/lib/sequence';
import { assertKey, signedLinks } from './grants';
import type { ServedStorage } from './storage';

/** The file on disk for a key, always inside the storage folder. */
export const localPath = (key: string) => {
  assertKey(key);

  const root = resolve(config.files.localDir);
  const path = resolve(root, key);

  if (!path.startsWith(root + sep)) {
    throw new Error('invalid storage key');
  }

  return path;
};

const madeFolder = async (key: string) => {
  const path = localPath(key);

  await mkdir(dirname(path), { recursive: true });

  return path;
};

/** Ends the write as soon as the body is longer than `size`. */
const atMost = (size: number) =>
  async function* cut(body: AsyncIterable<Uint8Array>) {
    let received = 0;

    for await (const chunk of body) {
      received += chunk.length;

      if (received > size) throw new Error('too large');

      yield chunk;
    }

    if (received !== size) throw new Error('cut off');
  };

/** A folder on this server, read and written through core's own signed links. */
export const diskStorage: ServedStorage = {
  ...signedLinks,
  async read(key) {
    return readFile(localPath(key));
  },
  async write(key, body) {
    const path = await madeFolder(key);

    // Never over an existing object (core's keys are unique).
    await writeFile(path, body, { flag: 'wx' });
  },
  async receive(key, body, size) {
    const target = await madeFolder(key);
    // One partial file per attempt: two PUTs on one link never write into each other.
    const partial = `${target}.${randomUUID()}.part`;

    try {
      const stored = await pipeline(
        body,
        atMost(size),
        createWriteStream(partial, { flags: 'wx' }),
      ).then(
        () => true,
        () => false,
      );

      if (!stored) return 'incomplete';

      // Uploaded once: the link can't replace bytes already sent (a hard link never overwrites).
      return await link(partial, target).then(
        () => 'stored' as const,
        () => 'exists' as const,
      );
    } finally {
      await rm(partial, { force: true });
    }
  },
  async open(key) {
    const file = await open(localPath(key)).catch(() => null);

    return file && Readable.toWeb(createReadStream('', { fd: file }));
  },
  async stat(key) {
    try {
      const info = await stat(localPath(key));

      return info.isFile() ? { size: info.size } : null;
    } catch {
      return null;
    }
  },
  async promote(from, to, seen) {
    const source = localPath(from);
    const info = await stat(source);

    if (info.size !== seen.size) throw new Error('the upload changed while it was being checked');

    // A hard link never replaces an existing file (EEXIST), then the temporary name goes.
    await link(source, await madeFolder(to));
    await unlink(source);
  },
  async remove(key) {
    await rm(localPath(key), { force: true });
  },
  async sweepUploads(olderThanMs) {
    const root = resolve(config.files.localDir, 'uploads');
    let removed = 0;

    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);

      await inOrder(entries, async (entry) => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
          await walk(path);
          await rmdir(path).catch(() => undefined);
        } else if (Date.now() - (await stat(path)).mtimeMs > olderThanMs) {
          await rm(path, { force: true });
          removed += 1;
        }
      });
    };

    await walk(root);

    return removed;
  },
};
