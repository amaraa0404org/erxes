import type { StartAnswer } from '@erxes/core-contract';
import type { Page } from '@playwright/test';
import { z } from 'zod';

/** Where web asks for each part again, after the page's start answer brought it. */
const PATHS = {
  me: 'auth/me',
  workspaces: 'workspaces',
  plugins: 'plugins',
} as const satisfies Partial<Record<keyof StartAnswer, string>>;

type Part = keyof typeof PATHS;

/** What the page gets instead of core's own answer. */
type Pretend = (own: unknown) => unknown;

/** Every answer a page pretends: they share one start answer. */
const pretended = new WeakMap<Page, Map<Part, Pretend>>();

const Answer = z.record(z.string(), z.unknown());

/** Answers `part` with what `pretend` makes of core's own answer, in the page's start answer too. */
export const pretendAnswer = async (page: Page, part: Part, pretend: Pretend) => {
  const parts = pretended.get(page) ?? new Map<Part, Pretend>();

  parts.set(part, pretend);

  if (!pretended.has(page)) {
    pretended.set(page, parts);

    await page.route('**/core/v1/start', async (route) => {
      const response = await route.fetch();

      if (!response.ok()) return route.fulfill({ response });

      const start = Answer.parse(await response.json());

      for (const [name, change] of parts) start[name] = change(start[name]);

      return route.fulfill({ response, json: start });
    });
  }

  await page.route(`**/core/v1/${PATHS[part]}`, async (route) => {
    const response = await route.fetch();

    return route.fulfill({ response, json: pretend(await response.json()) });
  });
};
