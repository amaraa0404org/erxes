import { describe, expect, it } from 'vite-plus/test';
import { deviceOf } from '~/lib/device';
import { personInitials } from '../ProfileAvatar';
import { initialLinkValues, linksChanged, linksPatch } from '../ProfileLinksFields';

describe('personal profile helpers', () => {
  it('computes initials from full name or email fallback', () => {
    expect(personInitials('Amartuvshin Surenjav', 'a@example.com')).toBe('AS');
    expect(personInitials('Nara', 'nara@example.com')).toBe('N');
    expect(personInitials('', 'nara@example.com')).toBe('N');
    expect(personInitials(null, '')).toBe('?');
  });

  it('tracks and diffs profile social links cleanly', () => {
    const initial = initialLinkValues({
      website: 'https://erxes.io',
      github: 'https://github.com/a',
    });

    expect(linksChanged(initial, initial)).toBe(false);
    expect(linksPatch(initial, initial)).toBeUndefined();

    const edited = { ...initial, website: '', twitter: ' https://x.com/erxes ' };
    expect(linksChanged(edited, initial)).toBe(true);
    expect(linksPatch(edited, initial)).toEqual({
      website: null,
      twitter: 'https://x.com/erxes',
    });
  });

  it('parses browser and OS labels from user agents', () => {
    expect(deviceOf(null)).toBe('—');
    expect(
      deviceOf('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36'),
    ).toBe('Chrome · Linux');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/136.0')).toBe(
      'Firefox · macOS',
    );
  });
});
