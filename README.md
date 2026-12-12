# Vespera

Vespera is a React/Vite video library and player with an Express API for local
development and Cloudflare Pages Functions for deployment.

## Run locally

```sh
npm install
npm run dev
```

## Deploy to Cloudflare Pages

Connect this GitHub repository in **Workers & Pages → Create application →
Pages → Connect to Git**. Use these build settings:

- Build command: `npm run build`
- Build output directory: `dist`

The `functions/api/` routes provide the metadata, discovery, torrent, and
streaming APIs. `wrangler.toml` enables the Node.js compatibility required by
the torrent generator. To preview locally, run `npm run pages:dev`; to deploy
from an authenticated Cloudflare CLI, run `npm run deploy`.
