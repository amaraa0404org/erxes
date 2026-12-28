import { describe, expect, it } from 'vite-plus/test';
import { isEditable, lastSent, rewritten } from '../resend';
import type { TranscriptMessage } from '../transcriptRows';

const text = { type: 'text', text: 'Ask @Bold and @Oyu' };

const mentions = {
  type: 'data-mentions',
  data: {
    mentions: [
      { type: 'member', id: 'u1', label: 'Bold' },
      { type: 'member', id: 'u2', label: 'Oyu' },
    ],
  },
};

const sender = { type: 'data-sender', data: { id: 'u1', name: 'Bold' } };

const wrote = (
  parts: { type: string }[],
  postedBy: string | null = null,
): Extract<TranscriptMessage, { role: 'user' }> => ({ role: 'user', key: 'k', parts, postedBy });

describe('a message sent again', () => {
  it('is the last one a member wrote, without what core added to it', () => {
    const answer: TranscriptMessage = {
      role: 'assistant',
      key: 'a',
      rows: [],
      startedAt: null,
      endedAt: null,
    };

    expect(lastSent([wrote([{ type: 'text' }]), wrote([sender, text, mentions]), answer])).toEqual([
      text,
      mentions,
    ]);
  });

  it('is none when a plugin or a workflow asked, or nobody did', () => {
    expect(lastSent([])).toBeUndefined();
    expect(lastSent([wrote([text], 'pms')])).toBeUndefined();
    expect(lastSent([wrote([{ type: 'data-automation' }, text])])).toBeUndefined();
  });

  it('takes new words, and keeps its files and the mentions still in it', () => {
    const files = { type: 'data-files', data: { files: [] } };

    expect(rewritten([sender, text, mentions, files], 'Ask @Oyu')).toEqual([
      { type: 'text', text: 'Ask @Oyu' },
      { type: 'data-mentions', data: { mentions: [{ type: 'member', id: 'u2', label: 'Oyu' }] } },
      files,
    ]);
    expect(rewritten([text, mentions], 'Never mind')).toEqual([
      { type: 'text', text: 'Never mind' },
    ]);
  });

  it('cannot be edited when it was a pressed button', () => {
    expect(isEditable([text])).toBe(true);
    expect(isEditable([text, { type: 'data-action' }])).toBe(false);
    expect(isEditable([{ type: 'data-files' }])).toBe(false);
  });
});
