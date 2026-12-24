import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NotFound,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { config } from '~/config';
import { contentDisposition } from './disposition';
import type { Storage } from './storage';

export type S3Settings = typeof config.files.s3;

const s3ClientOf = (s3: S3Settings) =>
  new S3Client({
    region: s3.region,
    endpoint: s3.endpoint,
    forcePathStyle: s3.forcePathStyle,
    credentials:
      s3.accessKeyId && s3.secretAccessKey
        ? { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }
        : undefined,
  });

const isNotFound = (error: unknown) =>
  error instanceof NotFound ||
  (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404);

export const s3Storage = (s3: S3Settings): Storage => {
  const client = s3ClientOf(s3);

  return {
    async uploadTarget(key, request) {
      const url = await getSignedUrl(
        client,
        // The size is part of the signature: S3 refuses a body of any other length.
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          ContentType: request.contentType,
          ContentLength: request.size,
        }),
        {
          expiresIn: request.expiresIn,
          signableHeaders: new Set(['content-type', 'content-length']),
        },
      );

      return { url, headers: { 'Content-Type': request.contentType } };
    },
    async stat(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }));

        return { size: head.ContentLength ?? 0, etag: head.ETag };
      } catch (error) {
        if (isNotFound(error)) return null;

        throw error;
      }
    },
    async downloadUrl(key, request) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          ResponseContentType: request.contentType,
          ResponseContentDisposition: contentDisposition(request.name, request.inline),
        }),
        { expiresIn: request.expiresIn },
      );
    },
    async promote(from, to, seen) {
      await client.send(
        new CopyObjectCommand({
          Bucket: s3.bucket,
          Key: to,
          CopySource: `${s3.bucket}/${from.split('/').map(encodeURIComponent).join('/')}`,
          // Exactly the bytes that were checked: a later PUT to the upload link changes the ETag.
          CopySourceIfMatch: seen.etag,
        }),
      );
      await client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: from }));
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: key }));
    },
    async read(key) {
      const object = await client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: key }));

      if (!object.Body) throw new Error(`storage object ${key} has no body`);

      return Buffer.from(await object.Body.transformToByteArray());
    },
    async write(key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          IfNoneMatch: '*',
        }),
      );
    },
  };
};
