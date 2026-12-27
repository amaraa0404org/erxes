import { handleAsNodeRequest } from 'cloudflare:node';

/**
 * Hands a request to the server that listens at `port` inside the Worker. Cloudflare keeps only
 * what is before the first comma of a User-Agent there, and every browser's has "(KHTML, like
 * Gecko)" before its name.
 */
export const askServer = (port: number, request: Request) => {
  const headers = new Headers(request.headers);
  const agent = headers.get('user-agent');

  if (!agent?.includes(',')) return handleAsNodeRequest(port, request);

  headers.set('user-agent', agent.replaceAll(',', ''));

  return handleAsNodeRequest(port, new Request(request, { headers }));
};

/** The answer, with `done` called once it is sent whole or its caller has gone. */
export const onceSent = (answer: Response, done: () => void) => {
  if (!answer.body) {
    done();

    return answer;
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();

  answer.body
    .pipeTo(writable)
    .catch(() => null)
    .finally(done);

  return new Response(readable, answer);
};
