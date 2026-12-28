import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vite-plus/test';
import { ProviderLogoImage } from '../ProviderLogoImage';

const logo = (of: Omit<Parameters<typeof ProviderLogoImage>[0], 'className'>) =>
  /data-logo="([^"]+)"/.exec(
    renderToStaticMarkup(createElement(ProviderLogoImage, { ...of, className: 'size-4' })),
  )?.[1];

describe("a model's logo", () => {
  it.each([
    ['anthropic/claude-opus-5', 'anthropic'],
    ['openai/gpt-5', 'openai'],
    ['google/gemini-3-pro', 'google-sign-in'],
    ['x-ai/grok-5', 'grok'],
    ['moonshotai/kimi-k3', 'kimi'],
  ])('is of who makes %s, not of the gateway it runs through', (model, key) => {
    expect(logo({ provider: 'openrouter', model })).toBe(key);
  });

  it('is of the provider when the model says nothing, else a plain icon', () => {
    expect(logo({ provider: 'anthropic' })).toBe('anthropic');
    expect(logo({ provider: 'openrouter', model: 'qwen/qwen4' })).toBe('openrouter');
    expect(logo({ model: 'qwen/qwen4' })).toBeUndefined();
    expect(logo({})).toBeUndefined();
  });
});
