import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Keeps this build's scripts, styles and pictures in the bucket of old builds, where web's Worker
 * finds them for tabs still open after the next deploy (`worker/index.ts`). Their names carry their
 * content's hash, so builds never mix. Only `worker:deploy` runs it, right before it deploys.
 */
const BUCKET = 'erxes-web-builds';

const dist = resolve(import.meta.dirname, 'dist');

/** Icons stay at their address until their package's version changes, and are thousands. */
const isKept = (file: string) =>
  !file.startsWith('static/icons/') && !file.endsWith('.LICENSE.txt');

const files = globSync('static/**/*.*', { cwd: dist }).filter(isKept);

if (files.length === 0) throw new Error('nothing is built: run `rsbuild build` first');

const folder = mkdtempSync(join(tmpdir(), 'erxes-web-build-'));
const list = join(folder, 'files.json');

try {
  writeFileSync(list, JSON.stringify(files.map((key) => ({ key, file: join(dist, key) }))));
  execFileSync(
    'wrangler',
    ['r2', 'bulk', 'put', BUCKET, '--remote', '--filename', list, '--concurrency', '40'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
} finally {
  rmSync(folder, { recursive: true });
}
