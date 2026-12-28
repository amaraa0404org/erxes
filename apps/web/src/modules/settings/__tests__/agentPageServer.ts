import { createElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import { vi } from 'vite-plus/test';
import { z } from 'zod';
import { directReplies, EMPLOYEE, threadOf, WATCHED } from './employee';
import { mount, setUpSettings } from './settingsHarness';

/** What core has and was told, for an AI employee's own page. */
export const server = {
  agent: EMPLOYEE as Record<string, unknown>,
  direct: [] as unknown[],
  replies: true,
  sent: [] as unknown[],
  lists: [] as URLSearchParams[],
  saved: [] as unknown[],
  stopped: 0,
};

const ANSWERS: Record<string, () => unknown> = {
  ...directReplies,
  '/core/v1/chat/settings': () => ({ agentIds: server.replies ? null : [], retentionDays: null }),
  '/core/v1/agents': () => ({ data: [server.agent] }),
  '/core/v1/agents/agent-1': () => server.agent,
  '/core/v1/plugins': () => ({ data: [] }),
  [`/core/v1/users/${EMPLOYEE.userId}`]: () => ({
    id: EMPLOYEE.userId,
    kind: 'agent',
    role: 'sales',
  }),
  '/core/v1/roles': () => ({
    data: [{ key: 'sales', name: 'Sales', permissions: [] }],
  }),
  '/core/v1/permissions': () => ({ data: [] }),
  '/core/v1/assistant/files': () => ({ data: [] }),
  '/core/v1/assistant/providers': () => ({ data: [{ provider: 'openai' }] }),
  '/core/v1/assistant/settings': () => ({
    codeMode: false,
    defaultProvider: null,
    defaultModel: null,
  }),
  '/core/v1/assistant/models': () => ({
    data: [
      {
        provider: 'openai',
        error: null,
        models: [{ id: 'gpt-a', family: 'gpt', name: 'GPT A', recommended: true, thinking: null }],
      },
    ],
  }),
  '/core/v1/assistant/threads/t1': () => threadOf('t1', 'user-9'),
  '/core/v1/assistant/threads/mine': () => threadOf('mine', null),
};

const answer = async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  // Its answer never comes: only a stop ends it.
  if (pathname === '/core/v1/agents/agent-1/try') return new Promise<Response>(() => undefined);

  if (pathname === '/core/v1/agents/agent-1/try/stop') {
    server.stopped += 1;

    return Response.json({ ok: true });
  }

  if (pathname === '/core/v1/chat/direct') server.direct.push(await request.json());

  if (pathname === '/core/v1/assistant/send') {
    server.sent.push(await request.json());

    return Response.json({ threadId: 't1' });
  }

  if (pathname === '/core/v1/assistant/threads') {
    server.lists.push(searchParams);

    return Response.json({
      data: [
        threadOf('t1', 'user-9', new Date().toISOString()),
        threadOf('t0', 'user-9', '2025-12-19T12:00:00.000Z'),
      ],
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    });
  }

  if (pathname === '/core/v1/assistant/threads/t1/watch') {
    return new Response(`event: message\ndata: ${JSON.stringify(WATCHED)}\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  }

  if (request.method === 'PATCH') {
    const change = z.record(z.string(), z.unknown()).parse(await request.json());

    server.saved.push(change);
    server.agent = { ...server.agent, ...change };
  }

  const reply = ANSWERS[pathname];

  return reply
    ? Response.json(reply())
    : Response.json({ code: 'NOT_FOUND', message: 'Not found' }, { status: 404 });
};

/** Core as it starts, with nothing told to it yet. */
export const resetServer = () =>
  Object.assign(server, {
    agent: EMPLOYEE,
    replies: true,
    direct: [],
    sent: [],
    lists: [],
    saved: [],
    stopped: 0,
  });

export const setUpAgentPage = async () => {
  await setUpSettings();
  vi.stubGlobal('fetch', answer);
  await import('../agents/AgentPage');
};

/** The page of an AI employee, beside the assistant its shared sessions open in. */
export const open = async (path: string, text: string) => {
  const { i18n } = await import('~/i18n');
  const { AgentPage } = await import('../agents/AgentPage');
  const { AssistantPage } = await import('~/modules/assistant/AssistantPage');

  await i18n.loadNamespaces('assistant');

  return mount(
    path,
    text,
    createElement(
      Routes,
      null,
      createElement(Route, { path: '/ai-team/:id', element: createElement(AgentPage) }),
      createElement(Route, {
        path: '/assistant',
        element: createElement(AssistantPage),
      }),
    ),
  );
};
