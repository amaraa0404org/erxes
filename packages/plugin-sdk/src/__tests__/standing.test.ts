import { describe, expect, it } from 'vite-plus/test';
import { closedAnswer } from '../standing';

const BROWSER = 'text/html,application/xhtml+xml,*/*;q=0.8';

describe('what a plugin answers for a closed workspace', () => {
  it('has nothing to say while it is open', () => {
    expect(closedAnswer('open')).toBeNull();
  });

  it('tells a sender to come back while it is paused, and not to once it is gone', () => {
    const paused = closedAnswer('paused', { method: 'POST', accept: '*/*' });

    expect(paused).toMatchObject({ status: 503, headers: { 'Retry-After': '3600' } });
    expect(JSON.parse(paused?.body ?? '')).toMatchObject({ code: 'WORKSPACE_PAUSED', status: 503 });

    for (const gone of [closedAnswer('deleted'), closedAnswer(null)]) {
      expect(gone?.status).toBe(410);
      expect(gone?.headers).not.toHaveProperty('Retry-After');
    }
  });

  it('shows a browser a page, in the first of its languages', () => {
    const titleIn = (acceptLanguage?: string) =>
      /<title>(.*)<\/title>/.exec(
        closedAnswer('paused', { accept: BROWSER, acceptLanguage })?.body ?? '',
      )?.[1];

    expect(titleIn('mn-MN,mn;q=0.9,en;q=0.8')).toBe('Түр хаалттай байна');
    expect(titleIn('en-US,en;q=0.9,mn;q=0.8')).toBe('Closed for now');
    expect(titleIn('de,mn;q=0.5')).toBe('Түр хаалттай байна');
    expect(titleIn()).toBe('Closed for now');
    // A form that is sent isn't a page that is opened.
    expect(closedAnswer('paused', { method: 'POST', accept: BROWSER })?.body).toMatch(/^\{/);
  });
});
