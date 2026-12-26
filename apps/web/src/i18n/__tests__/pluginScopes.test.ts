import { PLUGIN_SCOPES } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import en from '../locales/en/marketplace.json';
import mn from '../locales/mn/marketplace.json';

/** Whoever installs a plugin reads what it may do, never `customers:read`. */
describe('what a plugin may do', () => {
  it.each(Object.entries({ en, mn }))('has words for every scope in %s', (_language, words) => {
    const named = new Set(Object.keys(words.scope));

    expect(PLUGIN_SCOPES.filter((scope) => !named.has(scope.replace(':', '-')))).toEqual([]);
  });
});
