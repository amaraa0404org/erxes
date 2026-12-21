import { describe, expect, it } from 'vite-plus/test';
import enPersonal from '~/i18n/locales/en/personal.json';
import mnPersonal from '~/i18n/locales/mn/personal.json';
import { timeZoneOptions } from '~/lib/timeZones';
import { personInitials } from '../ProfileAvatar';

describe('personInitials', () => {
  it('takes first and last initials for multi-word names', () => {
    expect(personInitials('Olivia Owner', 'olivia@tuul.test')).toBe('OO');
    expect(personInitials('  Ada   Byron Lovelace ', 'ada@example.test')).toBe('AL');
  });

  it('uses the single initial for one-word names and falls back to email', () => {
    expect(personInitials('Olivia', 'olivia@tuul.test')).toBe('O');
    expect(personInitials('', 'olivia@tuul.test')).toBe('O');
    expect(personInitials(null, '  tuul@example.test')).toBe('T');
    expect(personInitials(undefined, '')).toBe('?');
  });
});

describe('timeZoneOptions', () => {
  it('omits an empty option when no time zone is saved yet', () => {
    const options = timeZoneOptions('');

    expect(options.some((option) => option.value === '')).toBe(false);
    expect(options.some((option) => option.value === 'UTC')).toBe(true);
  });
});

describe('personal locale parity', () => {
  it('defines matching keys in English and Mongolian', () => {
    const enKeys = Object.keys(enPersonal).toSorted();
    const mnKeys = Object.keys(mnPersonal).toSorted();

    expect(mnKeys).toEqual(enKeys);
  });
});
