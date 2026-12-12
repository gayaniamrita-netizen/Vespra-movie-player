import { onRequest } from './api/[[path]].ts';

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  TMDB_API_KEY?: string;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return onRequest({
      request,
      env,
      next: () => env.ASSETS.fetch(request),
    });
  },
};
