import { Username, USERNAME_MAX } from '@erxes/core-contract';
import { accounts, newId, type Transaction } from '@erxes/core-db';
import { inArray } from 'drizzle-orm';

/** Names that would read as the server's own voice, or as everyone in a chat. */
const RESERVED = new Set([
  'admin',
  'administrator',
  'all',
  'anonymous',
  'api',
  'billing',
  'channel',
  'everyone',
  'help',
  'here',
  'me',
  'moderator',
  'null',
  'official',
  'owner',
  'root',
  'security',
  'staff',
  'support',
  'system',
  'team',
  'undefined',
]);

export const isReserved = (username: string) =>
  RESERVED.has(username) || username.startsWith('erxes');

/** Mongolian and Russian letters as a passport writes them. */
const LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  ө: 'u',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ү: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

/** Room for the number or letters that tell two people of one name apart. */
const BASE_MAX = USERNAME_MAX - 8;

/** `Бат-Эрдэнэ Болд` → `bat.erdene.bold`; `user` when nothing is left, or it is an email. */
const baseOf = (fullName: string) => {
  const latin = fullName.includes('@')
    ? ''
    : fullName
        .normalize('NFC')
        .toLowerCase()
        .replace(/\p{Script=Cyrillic}/gu, (letter) => LATIN[letter] ?? '');

  const base = latin
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '.')
    .slice(0, BASE_MAX + 1)
    .replace(/^\.|\.$/g, '')
    .slice(0, BASE_MAX)
    .replace(/\.$/, '');

  return base || 'user';
};

const candidatesOf = (fullName: string) => {
  const base = baseOf(fullName);
  const numbered = Array.from({ length: 8 }, (_, index) => `${base}${index + 2}`);
  const random = `${base}_${newId().slice(-6).toLowerCase()}`;

  return [base, ...numbered, random].filter(
    (name) => Username.safeParse(name).success && !isReserved(name),
  );
};

/** A username made from a full name that nobody has now, in system work. */
export const freeUsername = async (tx: Transaction, fullName: string) => {
  const candidates = candidatesOf(fullName);

  const rows = await tx
    .select({ username: accounts.username })
    .from(accounts)
    .where(inArray(accounts.username, candidates));

  const used = new Set(rows.map((row) => row.username));
  const free = candidates.find((name) => !used.has(name));

  if (!free) throw new Error('no free username among the candidates');

  return free;
};
