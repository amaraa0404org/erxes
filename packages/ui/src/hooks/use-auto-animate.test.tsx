// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vite-plus/test';
import { useAutoAnimate } from './use-auto-animate';

const Chips = ({ names }: { names: string[] }) => (
  <div ref={useAutoAnimate(150)}>
    {names.map((name) => (
      <span key={name}>{name}</span>
    ))}
  </div>
);

it('moves a child that comes, once its code is in', async () => {
  const animate = vi.fn<() => object>(() => ({ addEventListener: () => undefined }));
  const names = ['a'];

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });

  const container = document.createElement('div');

  document.body.append(container);

  const root = createRoot(container);

  await act(async () => root.render(<Chips names={names} />));
  await vi.waitFor(async () => {
    names.push(`chip ${names.length}`);
    await act(async () => root.render(<Chips names={[...names]} />));
    expect(animate).toHaveBeenCalled();
  });

  await act(async () => root.unmount());
});
