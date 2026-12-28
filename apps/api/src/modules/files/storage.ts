import type { ReadableStream } from 'node:stream/web';
import type { FILE_STORAGES, FILE_STORES } from '@erxes/core-db/enums';
import { config } from '~/config';
import { bindings, onWorkers } from '~/lib/platform';
import { cloudflareImages, cloudflareStream } from './cloudflare';
import { diskStorage } from './diskStorage';
import { r2Storage } from './r2Storage';
import { s3Storage } from './s3Storage';

type FileStorage = (typeof FILE_STORAGES)[number];

export type FileStore = (typeof FILE_STORES)[number];

interface UploadRequest {
  contentType: string;
  size: number;
  expiresIn: number;
}

interface DownloadRequest {
  name: string;
  contentType: string;
  /** Show in the browser (images, PDFs) instead of saving. */
  inline: boolean;
  expiresIn: number;
}

/**
 * Where file bytes live. Keys are made by core, never by users: uploads go to
 * a temporary key (`uploads/<org>/<id>/<nonce>`), and only bytes core has
 * checked are promoted to the file's own key (`<org>/<yyyy>/<mm>/<id>`), which
 * nobody holds an upload link for — so checked bytes can't be replaced.
 */
export interface Storage {
  /** A link the client PUTs the bytes to, and the headers it must send. */
  uploadTarget(
    key: string,
    request: UploadRequest,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  /** The stored object's size (and version tag), or null when nothing is stored under the key. */
  stat(key: string): Promise<{ size: number; etag?: string } | null>;
  /**
   * Moves the object at `from` to `to` — exactly the version `stat` saw (S3:
   * copy if the ETag still matches). Throws if it changed or `to` exists.
   */
  promote(from: string, to: string, seen: { size: number; etag?: string }): Promise<void>;
  /** A short-lived link to read the object. */
  downloadUrl(key: string, request: DownloadRequest): Promise<string>;
  remove(key: string): Promise<void>;
  /** The object's bytes (imports read uploaded files with it; up to the upload limit, so in memory). */
  read(key: string): Promise<Buffer>;
  /** Stores bytes core made itself (export files) under one of core's own keys. */
  write(key: string, body: Buffer, contentType: string): Promise<void>;
  /**
   * Removes leftovers under `uploads/` older than `olderThanMs` (a link used
   * after its file was finished). S3: use a lifecycle rule on `uploads/` instead.
   */
  sweepUploads?(olderThanMs: number): Promise<number>;
}

/** Storage that core itself stands in front of: its links are core's (`grants.ts`). */
export interface ServedStorage extends Storage {
  /** Stores an upload of exactly `size` bytes, once: never over bytes already sent. */
  receive(
    key: string,
    body: ReadableStream<unknown>,
    size: number,
  ): Promise<'stored' | 'exists' | 'incomplete'>;
  /** The object's bytes, or null when nothing is stored under the key. */
  open(key: string): Promise<ReadableStream<Uint8Array> | null>;
}

/** R2 through its S3 API when core has keys for it (browsers then upload to it directly), else bound. */
const cloudflareStorage = () => {
  const { r2 } = config.files.cloudflare;
  const { files } = bindings();

  return files && !r2.accessKeyId ? r2Storage(files) : s3Storage(r2);
};

const DRIVERS: Record<FileStorage, () => Storage> = {
  local: () => diskStorage,
  s3: () => s3Storage(config.files.s3),
  cloudflare: cloudflareStorage,
};

const made = new Map<FileStorage, Storage>();

/** A driver, made once in Node. An S3 client keeps promises of the Worker's request that used it. */
const driverOf = (name: FileStorage) => {
  if (onWorkers) return DRIVERS[name]();

  const found = made.get(name) ?? DRIVERS[name]();

  made.set(name, found);

  return found;
};

let chosen: Storage | null = null;

/** The configured driver (FILES_STORAGE): where uploads go. */
export const storage = (): Storage => chosen ?? driverOf(config.files.driver);

const isServed = (driver: Storage): driver is ServedStorage => 'receive' in driver;

/** The configured driver when core serves its links itself, else null. */
export const servedStorage = () => {
  const driver = storage();

  return isServed(driver) ? driver : null;
};

/** Tests swap the driver; null makes the configured one anew. */
export const setStorage = (next: Storage | null) => {
  chosen = next;
  made.clear();
};

/** What a stored file needs wherever its bytes are. */
export type StoredBytes = Pick<Storage, 'downloadUrl' | 'remove' | 'read'>;

/**
 * Where one file's bytes are (`core_files.storage`), outside an organisation's
 * own bucket (`bucket.ts`). Null is a file from before that was recorded,
 * kept in the server's storage.
 */
export const storageOf = (name: Exclude<FileStore, 'bucket'> | null): StoredBytes => {
  if (name === null || name === config.files.driver) return storage();

  if (name === 'cloudflare_images') return cloudflareImages;

  if (name === 'cloudflare_stream') return cloudflareStream;

  return driverOf(name);
};
