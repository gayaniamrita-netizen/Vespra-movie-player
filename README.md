# Vespera

Vespera is a React/Vite video library and player with an Express API for local
development and a Cloudflare Worker API for deployment.

## Run locally

```sh
npm install
npm run dev
```

## Deploy to Cloudflare Workers

Set your `TMDB_API_KEY` secret on Cloudflare so live TMDB catalog syncing, upcoming movies/TV series feeds, and live TMDB search work in production:

```sh
npx wrangler secret put TMDB_API_KEY
```

(Or add `TMDB_API_KEY` under **Workers & Pages -> Settings -> Variables and Secrets** in the Cloudflare Dashboard.)

Authenticate Wrangler with `npx wrangler login`, then build and deploy:

```sh
npm run build
npx wrangler deploy
```

The Worker serves the Vite output from `dist` and forwards `/api/*` requests
to the handlers in `functions/api/`. Its assets configuration uses
single-page-application fallback so deep links load `index.html`. The
`wrangler.toml` enables the Node.js compatibility required by the torrent
generator. To preview locally with Wrangler, put `TMDB_API_KEY="..."` in `.dev.vars` and run `npm run worker:dev`; `npm run deploy` builds and deploys in one step.

