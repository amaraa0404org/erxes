/**
 * Applied migrations never change: fails when the text of a migration at the base commit is gone,
 * or runs in another order than it did. A database knows a migration by its text's hash
 * (src/migrate.ts), so one may get another number where two branches meet, and new ones may
 * stand between the old. Each is later than the one before, so drizzle-kit and the journal agree.
 *   pnpm db:check-applied <base ref>
 */
import { execFileSync } from 'node:child_process';
import { Journal } from '../src/migrate';

const DIR = 'packages/db/drizzle';

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', cwd: new URL('../../..', import.meta.url) });

const say = (line: string) => process.stdout.write(`${line}\n`);

const commitExists = (ref: string) => {
  try {
    git('cat-file', '-e', `${ref}^{commit}`);

    return true;
  } catch {
    return false;
  }
};

/** The migrations in journal order at a commit (none when the journal didn't exist yet). */
const journal = (ref: string) => {
  try {
    return Journal.parse(JSON.parse(git('show', `${ref}:${DIR}/meta/_journal.json`))).entries;
  } catch {
    return [];
  }
};

/** The migrations at a commit in the order they run, each with its file's hash. */
const texts = (ref: string) => {
  const blobs = new Map(
    git('ls-tree', '-r', ref, '--', `${DIR}/`)
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(/\s+/))
      .map(([, , blob = '', path = '']) => [path, blob]),
  );

  return journal(ref).map(({ tag }) => ({ tag, blob: blobs.get(`${DIR}/${tag}.sql`) }));
};

/** The migrations of `before` whose text `after` doesn't have, or not in the same order. */
const lost = (before: ReturnType<typeof texts>, after: ReturnType<typeof texts>) => {
  let from = 0;

  return before.flatMap(({ tag, blob }) => {
    const at = after.findIndex((entry, index) => index >= from && entry.blob === blob);

    if (at < 0) return [tag];
    from = at + 1;

    return [];
  });
};

/** Migrations that aren't later than every one before them. */
const tooOld = (entries: ReturnType<typeof journal>) =>
  entries.flatMap(({ tag, when }, index) => {
    const newest = Math.max(0, ...entries.slice(0, index).map((entry) => entry.when));

    return when > newest ? [] : [tag];
  });

const fail = (title: string, problems: string[]) => {
  process.stderr.write(`${title}\n${problems.map((problem) => `  ${problem}\n`).join('')}`);
  process.exitCode = 1;
};

const check = (base: string | undefined) => {
  const after = journal('HEAD');
  const old = tooOld(after);

  if (old.length) {
    fail('Not later than the migration before it. Generate it again:', old);

    return;
  }

  if (!base || /^0+$/.test(base)) {
    say('No base commit (new branch): nothing to compare.');

    return;
  }

  if (!commitExists(base)) {
    say(`Base ${base} is not in this checkout: nothing to compare.`);

    return;
  }

  const before = texts(base);
  const problems = lost(before, texts('HEAD'));

  if (problems.length) {
    fail(
      'Applied migrations were changed, or run in another order. Add a new migration instead:',
      problems,
    );

    return;
  }

  say(`Migrations: ${before.length} applied unchanged, ${after.length - before.length} new.`);
};

check(process.argv[2]);
