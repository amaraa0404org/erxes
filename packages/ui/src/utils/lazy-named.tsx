import { QueryClientContext } from '@tanstack/react-query';
import {
  type ComponentType,
  createElement,
  lazy,
  type JSXElementConstructor,
  type LazyExoticComponent,
  type ReactElement,
  type ReactNode,
  Suspense,
  use,
  useEffect,
  useReducer,
  useState,
} from 'react';

const loads = {
  /** How many have ended. */
  ended: 0,
  /** The boundaries showing a placeholder, told as each load ends. */
  waiting: new Set<() => void>(),
  /** What each failed one does to load again. */
  failed: new Set<() => void>(),
};

/**
 * Lets parts that failed to load try again: an error boundary's `onReset`. Each loads again the
 * next time it renders.
 */
export const retryFailedLoads = () => {
  for (const forget of loads.failed) forget();

  loads.failed.clear();
};

/** `promise`, marked once it is in as React marks one it has read, so `use` doesn't wait for it. */
const readable = <T,>(promise: Promise<T>) => {
  const mark = async () => Object.assign(promise, { status: 'fulfilled', value: await promise });

  mark().catch(() => undefined);

  return promise;
};

/**
 * What `load` brings, loaded once: `use(read())` in a component inside a `LoadingBoundary`.
 * `preload()` starts loading before that; when it fails, `read()` loads again.
 */
export const loadOnce = <T,>(load: () => Promise<T>) => {
  let loading: Promise<T> | undefined;

  const forget = () => {
    loading = undefined;
  };

  const run = async () => {
    try {
      return await load();
    } catch (error) {
      loads.failed.add(forget);

      throw error;
    } finally {
      loads.ended += 1;

      for (const show of loads.waiting) show();
    }
  };

  const read = () => (loading ??= readable(run()));

  return { read, preload: () => void read().catch(forget) };
};

type LazyPart<P> = ((props: P) => ReactElement) & { preload: () => void };

/** What a component takes. */
type PropsOf<T> = T extends JSXElementConstructor<infer P extends object> ? P : never;

/**
 * A component that loads as it first renders. `name` is its export in the module `load` brings. It
 * waits in the nearest `LoadingBoundary`; one that is loaded already draws at once, where
 * `React.lazy` shows the placeholder first. `preload()` starts loading before it renders.
 */
export function lazyNamed<M extends object, K extends keyof M & string>(
  load: () => Promise<M>,
  name: K,
): LazyPart<PropsOf<M[K]>>;
export function lazyNamed<K extends string, P extends object>(
  load: () => Promise<Record<K, ComponentType<P>>>,
  name: K,
): LazyPart<P>;
export function lazyNamed<K extends string, P extends object>(
  load: () => Promise<Record<K, ComponentType<P>>>,
  name: K,
) {
  let Part: ComponentType<P> | undefined;
  let waiting: { loading: unknown; Part: LazyExoticComponent<ComponentType<P>> } | undefined;

  const { read, preload } = loadOnce(async () => (Part = (await load())[name]));

  /** The part itself once it is in; until then one that suspends, a new one after a failure. */
  const part = () => {
    if (Part) return Part;

    const loading = read();

    const same = waiting?.loading === loading ? waiting : undefined;

    waiting = same ?? { loading, Part: lazy(async () => ({ default: await loading })) };

    return waiting.Part;
  };

  // Chosen once, as it mounts: another component later would start over and lose its state.
  const Lazy = (props: P) => createElement(useState(part)[0], props);

  return Object.assign(Lazy, { preload });
}

/** The placeholder and, while it is up, `onArrival` for each module or query that comes in. */
const Placeholder = ({ onArrival, children }: { onArrival: () => void; children: ReactNode }) => {
  const queryClient = use(QueryClientContext);
  const [endedBefore] = useState(loads.ended);

  useEffect(() => {
    // A load that ended after this was drawn, before anyone listened.
    if (loads.ended !== endedBefore) onArrival();

    loads.waiting.add(onArrival);

    const unsubscribe = queryClient?.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success') onArrival();
    });

    return () => {
      loads.waiting.delete(onArrival);
      unsubscribe?.();
    };
  }, [queryClient, endedBefore, onArrival]);

  return children;
};

/**
 * A placeholder for parts and queries that load. It goes as soon as they are in. `Suspense` alone
 * keeps them back until the last placeholder has been up for 300 ms, and starts their effects and
 * queries that late too; it doesn't when the boundary renders again itself, as this one does for
 * each module and query that comes in.
 */
export const LoadingBoundary = ({
  fallback,
  children,
}: {
  fallback?: ReactNode;
  children: ReactNode;
}) => {
  // The React Compiler would keep the `Suspense` element of the last time.
  'use no memo';

  // Rendering again gives `Suspense` new props, so React tries its children again.
  const [, onArrival] = useReducer((count: number) => count + 1, 0);

  return (
    <Suspense fallback={<Placeholder onArrival={onArrival}>{fallback}</Placeholder>}>
      {children}
    </Suspense>
  );
};
