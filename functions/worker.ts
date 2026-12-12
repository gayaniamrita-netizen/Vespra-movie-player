import { onRequest } from './api/[[path]].ts';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return onRequest({
      request,
      next: () => env.ASSETS.fetch(request),
    });
  },
};
