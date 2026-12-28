// @vitest-environment happy-dom
import type { AssistantMessagePart } from '@erxes/core-contract';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n, i18nReady } from '~/i18n';
import { button, fill, press } from '~/modules/settings/__tests__/employee';
import { Transcript } from '../Transcript';
import type { TranscriptMessage } from '../transcriptRows';

const onResend = vi.fn<(parts: AssistantMessagePart[]) => void>();
const onRegenerate = vi.fn<() => void>();

let root: Root | null = null;

beforeAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  await i18nReady;
  await i18n.loadNamespaces('assistant');
});

beforeEach(() => {
  onResend.mockClear();
  onRegenerate.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const asked = (key: string, text: string): TranscriptMessage => ({
  role: 'user',
  key,
  parts: [{ type: 'text', text }],
  postedBy: null,
});

const said = (key: string, text: string): TranscriptMessage => ({
  role: 'assistant',
  key,
  rows: [{ kind: 'text', key: `${key}-text`, text, streaming: false }],
  startedAt: null,
  endedAt: null,
});

const draw = async (busy: boolean) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  const transcript = createElement(Transcript, {
    messages: [asked('1', 'How many orders?'), said('2', 'Three'), said('3', 'Four')],
    footer: null,
    actions: {
      busy,
      onAction: () => undefined,
      onAsk: () => undefined,
      onResend,
      onRegenerate: busy ? undefined : onRegenerate,
    },
  });

  await act(async () =>
    root?.render(
      createElement(I18nextProvider, { i18n }, createElement(MemoryRouter, null, transcript)),
    ),
  );
};

describe('asking again in a chat', () => {
  it('regenerates the latest answer only', async () => {
    await draw(false);

    expect(document.querySelectorAll('[aria-label="Regenerate"]')).toHaveLength(1);
    await press('Regenerate');
    expect(onRegenerate).toHaveBeenCalledOnce();
  });

  it('sends a message again with other words', async () => {
    await draw(false);
    await press('Edit');

    const box = document.querySelector('textarea');

    expect(box?.value).toBe('How many orders?');
    expect(document.activeElement).toBe(box);
    await fill(box, 'How many orders today?');
    await press('Send');
    expect(onResend).toHaveBeenCalledWith([{ type: 'text', text: 'How many orders today?' }]);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('leaves the message as it was when the edit is cancelled', async () => {
    await draw(false);
    await press('Edit');
    await fill(document.querySelector('textarea'), 'Something else');
    await press('Cancel');

    expect(onResend).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('How many orders?');
  });

  it('offers neither while an answer is being written', async () => {
    await draw(true);

    expect(button('Regenerate')).toBeUndefined();
    expect(button('Edit')).toBeUndefined();
  });
});
