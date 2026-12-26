// @vitest-environment happy-dom
import { createInstance } from 'i18next';
import { act, type ReactNode, useState } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { describe, expect, it, vi } from 'vite-plus/test';
import { setupDomRender } from '../lib/render-in-dom';
import { Rating } from './rating';

const renderInDom = setupDomRender();
const i18n = createInstance();

void i18n.use(initReactI18next).init({ lng: 'en', resources: {}, initAsync: false });

const render = (node: ReactNode) =>
  renderInDom(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

const Field = ({ onPick }: { onPick: (stars: number) => void }) => {
  const [stars, setStars] = useState<number | null>(null);

  return (
    <Rating
      value={stars}
      onValueChange={(next) => {
        setStars(next);
        onPick(next);
      }}
    />
  );
};

describe('Rating', () => {
  it('says an average in words, and has nothing to press', () => {
    const page = render(<Rating value={4.5} />);

    expect(page.textContent).toBe('4.5 out of 5 stars');
    expect(page.querySelector('[role="radio"], input')).toBeNull();
  });

  it('is five radios when it is a field, and picks the one pressed', () => {
    const picked = vi.fn<(stars: number) => void>();
    const page = render(<Field onPick={picked} />);
    const stars = [...page.querySelectorAll<HTMLElement>('[role="radio"]')];

    expect(stars.map((star) => star.getAttribute('aria-label'))).toEqual(
      [1, 2, 3, 4, 5].map((star) => `${star} out of 5 stars`),
    );
    expect(page.querySelector('[aria-checked="true"]')).toBeNull();

    act(() => stars[3]?.click());

    expect(picked).toHaveBeenLastCalledWith(4);
    expect(page.querySelector('[aria-checked="true"]')).toBe(stars[3]);
  });
});
