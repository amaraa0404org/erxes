// @vitest-environment happy-dom
import type { AssistantWork } from '@erxes/core-contract';
import { act, createElement } from 'react';
import { useTranslation } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { AT, button, fill, press } from '~/modules/settings/__tests__/employee';
import { mount, setUpSettings, unmount } from '~/modules/settings/__tests__/settingsHarness';
import { WorkActions } from '../works/WorkParts';
import { WorkQuestion } from '../works/WorkQuestion';

const sent: [string, unknown][] = [];

beforeAll(async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', async (request: Request) => {
    if (request.method !== 'POST') return Response.json({ data: [] });

    const { pathname } = new URL(request.url);
    const body = await request.text();

    sent.push([pathname.replace('/core/v1/assistant/works/', ''), body ? JSON.parse(body) : {}]);

    return Response.json(workOf('working'));
  });
});

beforeEach(() => {
  sent.length = 0;
});

afterEach(unmount);

const workOf = (status: AssistantWork['status'], canAnswer = true): AssistantWork => ({
  id: 'work-1',
  agentId: 'user-9',
  recordType: 'core:customer',
  recordId: 'c1',
  status,
  steps: [],
  question: status === 'needs_you' ? { text: 'Which price?', options: ['Old', 'New'] } : null,
  canAnswer,
  result: null,
  denied: null,
  hidden: false,
  askedBy: 'user-1',
  answeredBy: null,
  canEscalate: false,
  escalation: null,
  updatedAt: AT,
});

const Work = ({ work }: { work: AssistantWork }) => {
  const { t } = useTranslation('common', { keyPrefix: 'assistant-work' });

  return createElement(work.question ? WorkQuestion : WorkActions, { work, t });
};

const draw = async (work: AssistantWork) => {
  await mount('/', '', createElement(Work, { work }));
};

describe('a question an AI employee asks on a record', () => {
  it('takes one of its options', async () => {
    await draw(workOf('needs_you'));
    await press('New');
    await vi.waitFor(() => expect(sent).toEqual([['work-1/answer', { option: 'New' }]]));
  });

  it("takes the member's own words", async () => {
    await draw(workOf('needs_you'));
    expect(document.querySelector('input')).toBeNull();
    await press('Other…');
    expect(document.activeElement).toBe(document.querySelector('input'));
    expect(button('Send')?.disabled).toBe(true);
    await fill(document.querySelector('input'), ' The one from May ');
    await press('Send');
    await vi.waitFor(() => expect(sent).toEqual([['work-1/answer', { text: 'The one from May' }]]));
  });

  it('folds the box away again on Cancel and on Escape', async () => {
    await draw(workOf('needs_you'));
    await press('Other…');
    await press('Cancel');
    expect(document.querySelector('input')).toBeNull();

    await press('Other…');
    await act(async () =>
      document
        .querySelector('input')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(document.querySelector('input')).toBeNull();
    expect(document.activeElement).toBe(button('Other…'));
    expect(sent).toEqual([]);
  });

  it('gives no box to a member who cannot answer', async () => {
    await draw(workOf('needs_you', false));
    expect(button('Other…')).toBeUndefined();

    expect(document.querySelector('input')).toBeNull();
  });
});

describe('a work that ended', () => {
  it.each(['blocked', 'stopped', 'partial'] as const)('is tried again when %s', async (status) => {
    await draw(workOf(status));
    expect(button('Stop')).toBeUndefined();
    await press('Retry');
    await vi.waitFor(() => expect(sent).toEqual([['work-1/retry', {}]]));
  });

  it('is not tried again when it is done or still open', async () => {
    await draw(workOf('done'));
    expect(button('Retry')).toBeUndefined();
    unmount();
    await draw(workOf('working'));
    expect(button('Retry')).toBeUndefined();
    expect(button('Stop')).toBeDefined();
  });
});
