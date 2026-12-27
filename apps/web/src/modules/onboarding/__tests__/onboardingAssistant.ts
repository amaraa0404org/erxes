import { act } from 'react';
import { expect, vi } from 'vite-plus/test';

/** What onboarding loads on first use: the assistant, the last step and its card for AI. */
export const loadLazyParts = () =>
  Promise.all([
    import('~/modules/assistant/AssistantPanel'),
    import('../components/LastStep'),
    import('../components/ConnectAiCard'),
  ]);

export const assistantPanel = () => {
  const panel = document.getElementById('assistant-panel');

  return panel && !panel.hidden ? panel : null;
};

export const panelText = () => {
  const panel = assistantPanel();

  expect(panel, 'the assistant panel is open').not.toBeNull();

  return panel?.textContent;
};

export const waitForGreeting = () =>
  vi.waitFor(() => expect(panelText()).toContain('Ask me anything'));

export const composerFocused = () => document.activeElement?.tagName === 'TEXTAREA';

export const newChat = () =>
  act(async () => {
    assistantPanel()?.querySelector<HTMLButtonElement>('button[aria-label="New chat"]')?.click();
  });

export const starters = () =>
  [...(assistantPanel()?.querySelectorAll('ul[aria-label="Suggestions"] button') ?? [])].map(
    (each) => each.textContent,
  );
