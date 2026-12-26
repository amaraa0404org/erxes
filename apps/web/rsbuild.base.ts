import type { RsbuildConfig } from '@rsbuild/core';
import { pluginBabel } from '@rsbuild/plugin-babel';
import { pluginReact } from '@rsbuild/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import reactCompiler from 'babel-plugin-react-compiler';
import { resolve } from 'node:path';

const ui = resolve(import.meta.dirname, '../../packages/ui/src');

/**
 * BlockNote's sheet styles ProseMirror's own classes (`.ProseMirror table`, the selected
 * node's outline), so it also reached the broadcast email editor (maily, also ProseMirror)
 * and, loading with the block editor's chunk, would beat maily's rules of the same
 * specificity whenever it loaded after them. Those rules keep their specificity but match
 * only inside BlockNote's editor, `.bn-editor` being its ProseMirror root. Tailwind has
 * inlined BlockNote's sheet into erxes-ui's editor.css by the time this runs.
 */
const scopeBlockNoteProseMirror = {
  postcssPlugin: 'erxes-scope-blocknote-prosemirror',
  Once(root: {
    source?: { input: { file?: string } };
    walkRules: (visit: (rule: { selectors: string[] }) => void) => void;
  }) {
    if (!/[\\/]modules[\\/]blocks[\\/]editor\.css$/.test(root.source?.input.file ?? '')) return;

    root.walkRules((rule) => {
      rule.selectors = rule.selectors.map((selector) => {
        if (selector.includes('bn-') || !selector.includes('.ProseMirror')) return selector;

        return /^\.ProseMirror(?![\w-])/.test(selector)
          ? selector.replace('.ProseMirror', '.ProseMirror:where(.bn-editor)')
          : `:where(.bn-editor) ${selector}`;
      });
    });
  },
};

/** How apps/web's two builds make a page: the app (rsbuild.config.ts) and the sign-in pages. */
export const plugins = () => [
  pluginReact(),
  // The React Compiler memoizes components and hooks, so a state change re-renders only
  // what reads it. Babel runs it on our own source before SWC; node_modules stay as shipped.
  pluginBabel({
    include: [resolve(import.meta.dirname, 'src'), ui],
    babelLoaderOptions: (options) => {
      options.plugins ??= [];
      options.plugins.unshift(reactCompiler);
    },
  }),
];

export const base = {
  resolve: {
    alias: {
      '~': './src',
      // erxes-ui is compiled from its source in packages/ui
      'erxes-ui$': `${ui}/index.ts`,
      'erxes-ui': ui,
    },
  },
  html: {
    title: 'erxes',
    // The erxes "X" mark (OrgLogoIcon) on the brand colour, `--primary`.
    favicon: './src/favicon.svg',
    meta: {
      // BlockNote keeps its toolbar above a phone's virtual keyboard only when the
      // keyboard resizes the page.
      viewport: 'width=device-width, initial-scale=1, interactive-widget=resizes-content',
    },
  },
  tools: {
    postcss: (_options, { addPlugins }) => addPlugins([tailwindcss(), scopeBlockNoteProseMirror]),
    rspack: { resolve: { fallback: { fs: false, path: false } } },
  },
} satisfies RsbuildConfig;
