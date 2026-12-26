// @vitest-environment happy-dom
import { computeAccessibleName } from 'dom-accessibility-api';
import { expect, it } from 'vite-plus/test';
import { setupDomRender } from '../lib/render-in-dom';
import { InfoCard } from './info-card';

const render = setupDomRender();

it('names its info button with the description the tooltip shows', () => {
  const container = render(<InfoCard title="Created" description="Tasks made in the period" />);
  const button = container.querySelector('button');

  expect(button && computeAccessibleName(button)).toBe('Tasks made in the period');
});
