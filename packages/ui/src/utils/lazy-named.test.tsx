// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useSuspenseQuery } from '@tanstack/react-query';
import {
  Component,
  type ComponentType,
  lazy,
  type ReactNode,
  startTransition,
  Suspense,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { lazyNamed, LoadingBoundary, retryFailedLoads } from './lazy-named';

// Rendered as in a browser, not in `act`: React keeps nothing back there.
const roots: Root[] = [];

const render = (node: ReactNode) => {
  const container = document.createElement('div');
  const root = createRoot(container);

  roots.push(root);
  flushSync(() => root.render(node));

  return container;
};

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
});

/** A page whose button leads to `next`, as a link does. */
const Pages = ({ next }: { next: ReactNode }) => {
  const [left, setLeft] = useState(false);
  const leave = () => startTransition(() => setLeft(true));

  return left ? (
    next
  ) : (
    <button type="button" onClick={leave}>
      First
    </button>
  );
};

const Counter = () => {
  const [count, setCount] = useState(0);

  return (
    <button type="button" onClick={() => setCount(count + 1)}>
      {count}
    </button>
  );
};

const pause = (ms = 0) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const Page = ({ name }: { name: string }) => <p>{name}</p>;

/** An error boundary whose button loads again what failed. */
class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  again = () => {
    retryFailedLoads();
    this.setState({ failed: false });
  };

  override render() {
    if (!this.state.failed) return this.props.children;

    return (
      <button type="button" onClick={this.again}>
        again
      </button>
    );
  }
}

/** A module that comes in when `arrive` is called. */
const module = () => {
  let resolve: ((module: { Page: typeof Page }) => void) | undefined;

  const loading = new Promise<{ Page: typeof Page }>((done) => {
    resolve = done;
  });

  return { load: () => loading, arrive: () => resolve?.({ Page }) };
};

type Boundary = ComponentType<{ fallback: ReactNode; children: ReactNode }>;

/** `node` in one of the two boundaries, with a query client of its own. */
const renderIn = (Waiting: Boundary, node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Waiting fallback="loading">{node}</Waiting>
    </QueryClientProvider>,
  );

describe('lazyNamed in a LoadingBoundary', () => {
  it('draws a page that is loaded at once, with no placeholder', async () => {
    const Lazy = lazyNamed(async () => ({ Page }), 'Page');

    Lazy.preload();
    await pause();

    const page = renderIn(LoadingBoundary, <Lazy name="Tickets" />);

    expect(page.textContent).toBe('Tickets');
  });

  it('shows a page as soon as it is in, while React alone still holds one back', async () => {
    const { load, arrive } = module();
    const Lazy = lazyNamed(load, 'Page');
    const Plain = lazy(async () => ({ default: (await load()).Page }));

    const page = renderIn(LoadingBoundary, <Lazy name="Tickets" />);
    const plain = renderIn(Suspense, <Plain name="Tickets" />);

    expect([page.textContent, plain.textContent]).toEqual(['loading', 'loading']);
    arrive();
    await vi.waitFor(() => expect(page.textContent).toBe('Tickets'), { interval: 5 });
    expect(plain.textContent).toBe('loading');
    await vi.waitFor(() => expect(plain.textContent).toBe('Tickets'));
  });

  it('shows what waits for a query as soon as that is in', async () => {
    const { load, arrive } = module();
    const queryFn = async () => Object.keys(await load()).join('');
    const Name = () => useSuspenseQuery({ queryKey: ['name'], queryFn }).data;
    const page = renderIn(LoadingBoundary, <Name />);
    const plain = renderIn(Suspense, <Name />);

    arrive();
    await vi.waitFor(() => expect(page.textContent).toBe('Page'), { interval: 5 });
    expect(plain.textContent).toBe('loading');
  });

  it('keeps the page a member leaves until the next one is in', async () => {
    const { load, arrive } = module();
    const Next = lazyNamed(load, 'Page');

    const page = renderIn(LoadingBoundary, <Pages next={<Next name="Next" />} />);

    page.querySelector('button')?.click();
    await pause(50);
    expect(page.textContent).toBe('First');
    arrive();
    await vi.waitFor(() => expect(page.textContent).toBe('Next'));
  });

  it('keeps what a page holds as it renders again', async () => {
    const { load, arrive } = module();

    const Lazy = lazyNamed(async () => {
      await load();

      return { Counter };
    }, 'Counter');

    const page = renderIn(LoadingBoundary, <Lazy />);

    arrive();
    await vi.waitFor(() => expect(page.textContent).toBe('0'));
    flushSync(() => page.querySelector('button')?.click());
    roots.at(-1)?.render(
      <QueryClientProvider client={new QueryClient()}>
        <LoadingBoundary fallback="loading">
          <Lazy />
        </LoadingBoundary>
      </QueryClientProvider>,
    );
    await pause(20);
    expect(page.textContent).toBe('1');
  });

  it('hands a failed load to the error boundary, and loads again after its reset', async () => {
    const load = vi
      .fn<() => Promise<{ Page: typeof Page }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('still offline'))
      .mockResolvedValue({ Page });

    const Lazy = lazyNamed(load, 'Page');
    const caught = vi.spyOn(console, 'error').mockImplementation(() => {});

    // A failed preload isn't shown: the page loads again as it renders.
    Lazy.preload();
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());

    const page = render(
      <Catch>
        <LoadingBoundary fallback="loading">
          <Lazy name="Tickets" />
        </LoadingBoundary>
      </Catch>,
    );

    await vi.waitFor(() => expect(page.textContent).toBe('again'));
    expect(load).toHaveBeenCalledTimes(2);
    page.querySelector('button')?.click();
    await vi.waitFor(() => expect(page.textContent).toBe('Tickets'));
    expect(load).toHaveBeenCalledTimes(3);
    caught.mockRestore();
  });
});
