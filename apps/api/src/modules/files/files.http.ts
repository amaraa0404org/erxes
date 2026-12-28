import { files, requestOrgId, withOrg, withSystem } from '@erxes/core-db';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { Router } from 'express';
import { config } from '~/config';
import { enforceKeyAccess } from '~/http/access';
import { fail, notFound } from '~/http/errors';
import { recordAudit } from '~/modules/audit/audit.service';
import { requireOpenDoor, standingOf } from '~/modules/plans/doors';
import { downloadUrlOf, readyFile } from './files.service';
import { contentDisposition } from './disposition';
import { addressElsewhere } from './fileWorkspace';
import { type FileGrant, readGrant } from './grants';
import { servedStorage } from './storage';

/** The storage behind core's own signed links, and what this link grants. */
const granted = (token: string, op: FileGrant['op'], refusal: string) => {
  const stored = servedStorage();
  const grant = readGrant(token);

  if (!stored || grant?.op !== op) throw fail('INVALID_SIGNATURE', refusal);

  return { stored, grant };
};

/**
 * Signed links of storage core serves itself (`/core/v1/files/signed/<token>`):
 * the token says which object, what may be done and until when. Mounted before
 * the JSON body parser, so uploads stream to storage untouched.
 */
export const signedFilesRouter = Router();

signedFilesRouter.put('/:token', async (req, res) => {
  const { stored, grant } = granted(
    req.params.token,
    'put',
    'This upload link is not valid or has expired',
  );

  const [contentType = ''] = (req.get('content-type') ?? '').split(';');

  if (contentType.trim().toLowerCase() !== grant.contentType) {
    throw fail('CONTENT_TYPE_MISMATCH', `Send the file as ${grant.contentType}`);
  }

  const declared = Number(req.get('content-length'));

  if (Number.isFinite(declared) && declared !== grant.size) {
    throw fail('SIZE_MISMATCH', 'The file size differs from the one declared');
  }

  const upload: ReadableStream<unknown> = Readable.toWeb(req);
  const outcome = await stored.receive(grant.key, upload, grant.size ?? 0);

  if (outcome === 'incomplete') {
    if (res.headersSent) return;

    throw fail('SIZE_MISMATCH', 'The upload was cut off or differs from the size declared');
  }

  if (outcome === 'exists') throw fail('ALREADY_UPLOADED', 'This upload link was already used');

  res.status(204).end();
});

signedFilesRouter.get('/:token', async (req, res) => {
  const { stored, grant } = granted(
    req.params.token,
    'get',
    'This link is not valid or has expired',
  );

  const body = await stored.open(grant.key);

  if (!body) throw notFound('File');

  res.setHeader('Content-Type', grant.contentType ?? 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    contentDisposition(grant.name ?? 'file', Boolean(grant.inline)),
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Even a file shown inline can't run scripts or reach erxes.
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  );
  res.setHeader('Cache-Control', `private, max-age=${config.files.linkTtlSeconds}`);

  await pipeline(Readable.fromWeb(body), res).catch((error: unknown) => {
    req.log.info({ err: error }, 'a download was cut off');
  });
});

/**
 * `GET /core/v1/files/:id/download` for signed-in members and plugins: a
 * stable address (for `<img src>`, links) that checks access, then redirects
 * to a short-lived storage link. `?download=1` saves instead of showing. A link that names no
 * workspace is answered in the one of the person's that has the file.
 */
export const downloadRouter = Router();

downloadRouter.get('/files/:id/download', async (req, res) => {
  await enforceKeyAccess('files.get');

  res.setHeader('Cache-Control', 'private, no-store');

  const elsewhere = await addressElsewhere(req, req.params.id);

  if (elsewhere) return res.redirect(302, elsewhere);

  const url = await withOrg(requestOrgId(), async (tx) => {
    const row = await readyFile(tx, req.params.id);
    const saving = req.query.download === '1';
    const address = await downloadUrlOf(tx, row, saving);

    // Saving a copy is audited; showing a picture inline (avatars, previews) is not.
    if (saving) {
      await recordAudit(tx, {
        action: 'file.downloaded',
        targetType: 'file',
        targetId: row.id,
        targetLabel: row.name,
      });
    }

    return address;
  });

  return res.redirect(302, url);
});

const PublicId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * `GET /core/v1/files/public/:id` for anyone, with no sign-in: pictures in emails, which
 * mail clients fetch on their own. Only a ready file uploaded as public answers; every
 * other id is a 404, so the address shows nothing else and lists nothing.
 */
export const publicFilesRouter = Router();

publicFilesRouter.get('/files/public/:id', async (req, res) => {
  const id = PublicId.safeParse(req.params.id);

  const [row] = id.success
    ? await withSystem('public file lookup', (tx) =>
        tx
          .select({ ...getTableColumns(files), standing: standingOf(files) })
          .from(files)
          .where(and(eq(files.id, id.data), eq(files.public, true), eq(files.status, 'ready')))
          .limit(1),
      )
    : [];

  if (!row) throw notFound('File');

  requireOpenDoor(row.standing);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.redirect(302, await withOrg(row.orgId, (tx) => downloadUrlOf(tx, row, false)));
});
