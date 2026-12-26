import { transformAsync } from '@babel/core';
import reactCompiler from 'babel-plugin-react-compiler';

/**
 * Runs the React Compiler on our own components and hooks, as the app's build does (apps/web/rsbuild.base.ts):
 * it decides which of them render again, so a test without it can pass where the app fails.
 */
export const compiled = () => ({
  name: 'react-compiler',
  enforce: 'pre' as const,
  async transform(code: string, id: string) {
    if (!/\.tsx?$/.test(id) || id.includes('node_modules')) return null;

    const done = await transformAsync(code, {
      filename: id,
      babelrc: false,
      configFile: false,
      sourceMaps: true,
      parserOpts: { plugins: id.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'] },
      plugins: [reactCompiler],
    });

    return done?.code ? { code: done.code, map: done.map } : null;
  },
});
