import { stored } from 'erxes-ui';
import { useSetAtom, useStore } from 'jotai';
import { type RefObject, useEffect, useEffectEvent, useRef } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import { z } from 'zod';
import { currentPageKey } from './pageHistory';

/** How far a page's boxes were scrolled: `[top, left]` by each box's place in the page. */
const Scrolls = z.record(z.string(), z.tuple([z.number(), z.number()]));

type Scrolls = z.infer<typeof Scrolls>;

/** By the page's place in the tab's history, for this tab. */
const scrollsState = stored({
  key: 'erxes:page-scrolls',
  schema: z.record(z.string(), Scrolls),
  initial: {},
  session: true,
});

const KEPT_PAGES = 50;

/** How long a page may take to load what it was scrolled to. */
const PATIENCE_MS = 8000;

/** What the person does when they scroll by themselves. */
const OWN_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** A box's place in the page: which child of which, from `frame` down. */
const placeOf = (frame: HTMLElement, box: Element) => {
  const steps: number[] = [];
  let element: Element | null = box;

  while (element && element !== frame) {
    steps.unshift(element.parentElement ? [...element.parentElement.children].indexOf(element) : 0);
    element = element.parentElement;
  }

  return steps.join('.');
};

const boxAt = (frame: HTMLElement, place: string) =>
  place
    .split('.')
    .reduce<Element | undefined>((element, step) => element?.children[Number(step)], frame);

/**
 * Scrolls the boxes back as the page fills, each until it is where it was, so a list loads on
 * down to it. The person's first move ends it. Returns what stops it.
 */
const restore = (frame: HTMLElement, scrolls: Scrolls) => {
  const left = new Map(Object.entries(scrolls));
  const ended = new AbortController();

  const place = () => {
    for (const [at, [top, across]] of left) {
      const box = boxAt(frame, at);

      if (box) {
        box.scrollTo({ top, left: across, behavior: 'instant' });

        if (Math.abs(box.scrollTop - top) < 2 && Math.abs(box.scrollLeft - across) < 2) {
          left.delete(at);
        }
      }
    }

    if (!left.size) ended.abort();
  };

  const observer = new MutationObserver(place);
  const patience = window.setTimeout(() => ended.abort(), PATIENCE_MS);

  ended.signal.addEventListener('abort', () => {
    observer.disconnect();
    window.clearTimeout(patience);
  });

  for (const move of OWN_MOVES) {
    window.addEventListener(move, () => ended.abort(), { signal: ended.signal, passive: true });
  }

  observer.observe(frame, { childList: true, subtree: true });
  place();

  return ended;
};

/**
 * Going back to a page finds it scrolled where it was left, a plugin's too, also after a full
 * page load. Boxes marked `data-keeps-scroll` see to it themselves. It draws nothing: a component
 * so that it loads after the page.
 */
export const ScrollMemory = ({ frame }: { frame: RefObject<HTMLElement | null> }) => {
  const { key } = useLocation();
  const returned = useNavigationType() === NavigationType.Pop;
  const store = useStore();
  const setScrolls = useSetAtom(scrollsState);
  // The page on screen, what moved on it since the last write, and its scrolling back.
  const page = useRef<string | null>(null);
  const moved = useRef<Scrolls>({});
  const restoring = useRef<AbortController | null>(null);

  const write = useEffectEvent(() => {
    const at = page.current;
    const now = moved.current;

    if (at === null || !Object.keys(now).length) return;

    moved.current = {};
    setScrolls(({ [at]: before, ...others }) =>
      Object.fromEntries([
        ...Object.entries(others).slice(1 - KEPT_PAGES),
        [at, { ...before, ...now }],
      ]),
    );
  });

  /** What `before` had scrolled and still shows: a panel opened over a list leaves the list there. */
  const stillShown = (element: HTMLElement, before: string | null) =>
    Object.fromEntries(
      Object.entries((before === null ? null : store.get(scrollsState)[before]) ?? {}).filter(
        ([at, [top, across]]) => {
          const box = boxAt(element, at);

          return box && (top > 0 || across > 0) && box.scrollTop === top;
        },
      ),
    );

  const arrive = useEffectEvent(() => {
    const before = page.current;

    write();
    restoring.current?.abort();
    restoring.current = null;
    page.current = currentPageKey();

    if (page.current === null || !frame.current) return;

    if (returned) {
      const saved = store.get(scrollsState)[page.current];

      if (saved) restoring.current = restore(frame.current, saved);
    } else if (page.current !== before) {
      moved.current = stillShown(frame.current, before);
      write();
    }
  });

  useEffect(() => arrive(), [key]);

  useEffect(() => {
    const element = frame.current;

    if (!element) return;

    let timer = 0;

    const onScroll = ({ target }: Event) => {
      if (
        !(target instanceof HTMLElement) ||
        target instanceof HTMLTextAreaElement ||
        target.closest('[data-keeps-scroll]') ||
        // A list that grows upwards, such as a chat, opens at its newest line.
        target.scrollTop < 0 ||
        restoring.current?.signal.aborted === false
      ) {
        return;
      }

      moved.current[placeOf(element, target)] = [target.scrollTop, target.scrollLeft];
      window.clearTimeout(timer);
      timer = window.setTimeout(() => write(), 200);
    };

    const onLeave = () => write();

    element.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('pagehide', onLeave);

    return () => {
      window.clearTimeout(timer);
      restoring.current?.abort();
      element.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('pagehide', onLeave);
    };
  }, [frame]);

  return null;
};
