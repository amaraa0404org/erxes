import { expect, it } from 'vite-plus/test';
import { nextPageQuery } from '../nextPage';

const goesOnTo = (next: string) => nextPageQuery.next.parse(next);

it('goes on to pages of this site, with their query and fragment', () => {
  const pages = [
    '/',
    '/o/org1/contacts/customers?tag=vip#row',
    '/core/v1/oauth/authorize?client_id=a&state=b',
  ];

  expect(pages.map(goesOnTo)).toEqual(pages);
});

it('never goes on to another site, however the address is spelled', () => {
  const elsewhere = [
    'https://evil.test/',
    '//evil.test',
    '/\\evil.test',
    '/\t/evil.test',
    '\\\\evil.test',
    'javascript:alert(1)',
    'evil.test',
    '',
  ];

  expect(elsewhere.map(goesOnTo)).toEqual(elsewhere.map(() => null));
});
