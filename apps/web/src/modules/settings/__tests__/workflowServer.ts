import { z } from 'zod';
import { automationOf } from './employee';

type Row = ReturnType<typeof automationOf>;

/** Core's automations and what it was told about them. */
export const server = {
  automations: [] as Row[],
  /** Every change sent, as "METHOD path" with its body. */
  sent: [] as [string, unknown][],
  /** What core finds wrong when a workflow is turned on. */
  problems: [] as string[],
};

/** The one event a workflow can start on. */
export const CATALOG = {
  triggers: [
    { type: 'core.customer.created', label: 'Customer created', plugin: null, source: 'core' },
  ],
  actions: [],
};

const change = (id: string, over: Record<string, unknown>) => {
  server.automations = server.automations.map((row) => (row.id === id ? { ...row, ...over } : row));

  return Response.json(server.automations.find((row) => row.id === id));
};

/** Core's automations, kept in memory: create, change, turn on and off, start and delete. */
export const write = async (request: Request, pathname: string) => {
  const text = await request.text();
  const body = z.record(z.string(), z.unknown()).parse(text ? JSON.parse(text) : {});
  const [id = '', action] = pathname.replace('/core/v1/automations', '').split('/').slice(1);

  server.sent.push([`${request.method} ${pathname.replace('/core/v1', '')}`, body]);

  if (request.method === 'DELETE') {
    server.automations = server.automations.filter((row) => row.id !== id);

    return Response.json({ id });
  }

  if (!id) {
    const made = automationOf({ ...body, id: 'made-1', status: 'draft', nextRunAt: null });

    server.automations = [made, ...server.automations];

    return Response.json(made);
  }

  if (action === 'activate' && server.problems.length > 0)
    return Response.json(
      {
        defined: true,
        code: 'INVALID_AUTOMATION',
        status: 400,
        message: 'The automation is not ready',
        data: { problems: server.problems },
      },
      { status: 400 },
    );

  if (action === 'activate') return change(id, { status: 'active' });

  if (action === 'pause') return change(id, { status: 'paused' });

  if (action === 'start') return Response.json({ started: 1, skipped: 0, continuing: false });

  return change(id, body);
};
