import { lazyNamed, LoadingBoundary } from 'erxes-ui';

const Renderer = lazyNamed(() => import('./MarkdownRenderer'), 'MarkdownRenderer');

/** Loads the renderer ahead of a text that is on its way. */
export const loadMarkdown = Renderer.preload;

/** A text in Markdown. It shows plain until the renderer has loaded, with the page's first one. */
export const Markdown = (props: { text: string; streaming: boolean }) => (
  <LoadingBoundary
    fallback={
      <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{props.text}</p>
    }
  >
    <Renderer {...props} />
  </LoadingBoundary>
);
