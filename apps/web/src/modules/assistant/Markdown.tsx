import { Suspense } from 'react';
import { lazyNamed } from '~/lib/lazyNamed';

interface MarkdownProps {
  text: string;
  streaming: boolean;
}

const load = () => import('./MarkdownRenderer');

const Renderer = lazyNamed<'MarkdownRenderer', MarkdownProps>(load, 'MarkdownRenderer');

/** Loads the renderer ahead of a text that is on its way. The text itself tries again. */
export const loadMarkdown = () => {
  load().catch(() => undefined);
};

/** A text in Markdown. It shows plain until the renderer has loaded, with the page's first one. */
export const Markdown = (props: MarkdownProps) => (
  <Suspense
    fallback={
      <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{props.text}</p>
    }
  >
    <Renderer {...props} />
  </Suspense>
);
