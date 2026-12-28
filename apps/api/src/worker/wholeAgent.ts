/**
 * The request as the server inside the Worker takes it. Cloudflare keeps only what is before the
 * first comma of a User-Agent there, and every browser's has "(KHTML, like Gecko)" before its name.
 */
export const withWholeAgent = (request: Request) => {
  const agent = request.headers.get('user-agent');

  if (!agent?.includes(',')) return request;

  const headers = new Headers(request.headers);

  headers.set('user-agent', agent.replaceAll(',', ''));

  return new Request(request, { headers });
};
