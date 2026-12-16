import { describe, expect, it } from 'vite-plus/test';
import { WORKSPACE_TONES, workspaceTone } from '../workspaces';

describe('workspace tone', () => {
  it('gives a name the same tint every time, whatever its case or spacing', () => {
    expect(workspaceTone('Tuul Coffee Roasters')).toBe(workspaceTone('Tuul Coffee Roasters'));
    expect(workspaceTone('  tuul coffee roasters ')).toBe(workspaceTone('Tuul Coffee Roasters'));
  });

  it('picks one of the semantic tints, for any name', () => {
    for (const name of [
      '',
      '?',
      'Northwind Trading',
      'Монгол Пост',
      '🚀 Launch',
      'x'.repeat(500),
    ]) {
      expect(WORKSPACE_TONES).toContain(workspaceTone(name));
    }
  });

  it('spreads organisations over every tint', () => {
    const names = Array.from({ length: 60 }, (_, index) => `Organisation ${index}`);

    expect(new Set(names.map(workspaceTone)).size).toBe(WORKSPACE_TONES.length);
  });
});
