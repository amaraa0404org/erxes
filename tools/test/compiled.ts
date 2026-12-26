import { transformAsync } from '@babel/core';
import reactCompiler from 'babel-plugin-react-compiler';

/**
 * Runs the React Compiler on our own components and hooks, as the app's build does
 * (apps/web/rsbuild.base.ts): it decides which of them render again, so a test without it can pass
 * where the app fails. A `.ts` file without a hook has nothing to compile.
 */
export const compiled = () => ({
  name: 'react-compiler',
  enforce: 'pre' as const,
  async transform(code: string, id: string) {
    const jsx = id.endsWith('.tsx');

    if (id.includes('node_modules') || /\.test\.tsx?$/.test(id)) return null;

    if (!jsx && !(id.endsWith('.ts') && /\buse[A-Z]/.test(code))) return null;

    const done = await transformAsync(code, {
      filename: id,
      babelrc: false,
      configFile: false,
      sourceMaps: true,
      parserOpts: { plugins: jsx ? ['typescript', 'jsx'] : ['typescript'] },
      plugins: [reactCompiler],
    });

    return done?.code ? { code: done.code, map: done.map } : null;
  },
});
