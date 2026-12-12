import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  extractArchiveTorrent,
  isAllowedRemoteMediaUrl,
  normalizeArchiveFilesToStreams,
  pickBestItunesMovie,
  pickBestTvmazeShow,
  pickBestWikipediaPoster,
  type ArchiveFileEntry,
  type ItunesMovieDoc,
  type TvMazeShowEntry,
  type WikipediaQueryPage,
} from './src/utils/metadataResolvers.ts';
import { buildWebSeedTorrent } from './src/utils/torrentBuilder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface PosterResult {
  posterUrl: string | null;
  synopsis?: string;
  year?: number;
  genres?: string[];
  rating?: number;
  directorOrCreator?: string;
  source: string;
}

const posterCache = new Map<string, PosterResult>();

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'VesperaMediaApp/1.0' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolvePosterMetadata(
  title: string,
  kind: 'movie' | 'series',
  year?: number
): Promise<PosterResult> {
  const cacheKey = `${kind}:${title.toLowerCase()}:${year ?? ''}`;
  const cached = posterCache.get(cacheKey);
  if (cached) return cached;

  let result: PosterResult = { posterUrl: null, source: 'none' };

  if (kind === 'series') {
    const tvmazeData = await fetchJsonWithTimeout<TvMazeShowEntry[]>(
      `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`
    );
    const match = tvmazeData ? pickBestTvmazeShow(tvmazeData, title) : null;
    if (match) {
      result = {
        posterUrl: match.posterUrl,
        synopsis: match.synopsis,
        year: match.year,
        genres: match.genres,
        rating: match.rating,
        source: 'tvmaze',
      };
    }
  } else {
    const itunesData = await fetchJsonWithTimeout<{ results?: ItunesMovieDoc[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        title
      )}&media=movie&country=US&limit=6`
    );
    const match = itunesData?.results
      ? pickBestItunesMovie(itunesData.results, title, year)
      : null;
    if (match) {
      result = {
        posterUrl: match.posterUrl,
        synopsis: match.synopsis,
        year: match.year,
        directorOrCreator: match.director,
        source: 'itunes',
      };
    }
  }

  // Fallback to Wikipedia poster search (movies & TV series)
  if (!result.posterUrl) {
    const wikiQuery = `${title}${year ? ` ${year}` : ''} ${
      kind === 'series' ? 'TV series' : 'film'
    }`;
    const wikiJson = await fetchJsonWithTimeout<{
      query?: { pages?: Record<string, WikipediaQueryPage> };
    }>(
      `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        wikiQuery
      )}&gsrlimit=3&prop=pageimages|extracts&exintro=1&explaintext=1&pilicense=any&pithumbsize=600&format=json`
    );
    const wikiMatch = pickBestWikipediaPoster(wikiJson?.query?.pages, title);
    if (wikiMatch) {
      result = {
        posterUrl: wikiMatch.posterUrl,
        synopsis: wikiMatch.synopsis,
        year,
        source: 'wikipedia',
      };
    }
  }

  // Fallback to Internet Archive thumbnail (require close title match)
  if (!result.posterUrl) {
    const archiveSearch = await fetchJsonWithTimeout<{
      response?: { docs?: Array<{ identifier?: string; title?: string; year?: number }> };
    }>(
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
        `mediatype:movies AND title:"${title.replace(/"/g, '')}"`
      )}&fl[]=identifier,title,year&sort[]=downloads+desc&rows=5&output=json`
    );
    const doc = (archiveSearch?.response?.docs ?? []).find(
      (d) =>
        d.identifier &&
        d.title &&
        d.title.toLowerCase().includes(title.trim().toLowerCase())
    );
    if (doc?.identifier) {
      result = {
        posterUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
        year: doc.year,
        source: 'archive.org',
      };
    }
  }

  posterCache.set(cacheKey, result);
  return result;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // 1. Auto-fetch official movie / TV series poster & metadata
  app.get('/api/metadata/poster', async (req, res) => {
    const title = String(req.query.title ?? '').trim();
    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    const yearRaw = Number(req.query.year);
    const year = Number.isFinite(yearRaw) && yearRaw > 1880 ? yearRaw : undefined;

    if (!title) {
      res.status(400).json({ error: 'Missing title parameter' });
      return;
    }

    const meta = await resolvePosterMetadata(title, kind, year);
    res.json(meta);
  });

  // 2. Discover online open-access movies & TV series with posters, multi-res streams, and .torrent files
  app.get('/api/discover/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const kind =
      req.query.kind === 'series'
        ? 'series'
        : req.query.kind === 'movie'
        ? 'movie'
        : 'all';

    const queryExpr = q
      ? kind === 'series'
        ? `mediatype:movies AND format:MPEG4 AND (subject:television OR subject:series OR title:(${q})) AND (${q})`
        : `mediatype:movies AND format:MPEG4 AND (${q})`
      : kind === 'series'
      ? `mediatype:movies AND format:MPEG4 AND (title:"Sherlock Holmes" OR title:"Flash Gordon" OR title:"The Beverly Hillbillies")`
      : `mediatype:movies AND format:MPEG4 AND (identifier:Sintel OR identifier:Night.Of.The.Living.Dead_1080p OR identifier:his_girl_friday OR identifier:Metropolis_1927 OR identifier:ThePhantomOfTheOpera1925)`;

    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      queryExpr
    )}&fl[]=identifier,title,year,description,creator,downloads&sort[]=downloads+desc&rows=8&output=json`;

    const searchJson = await fetchJsonWithTimeout<{
      response?: {
        docs?: Array<{
          identifier: string;
          title?: string;
          year?: number | string;
          description?: string | string[];
          creator?: string | string[];
          downloads?: number;
        }>;
      };
    }>(searchUrl, 9000);

    const docs = searchJson?.response?.docs ?? [];
    const enriched = await Promise.all(
      docs.map(async (doc) => {
        const meta = await fetchJsonWithTimeout<{ files?: ArchiveFileEntry[] }>(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
          8000
        );
        const files = meta?.files ?? [];
        const streams = normalizeArchiveFilesToStreams(files, doc.identifier);
        const torrent = extractArchiveTorrent(files, doc.identifier);

        const cleanTitle = String(doc.title || doc.identifier).trim();
        const yearNum = Number(doc.year) || 2024;
        const posterMeta = await resolvePosterMetadata(
          cleanTitle,
          kind === 'series' ? 'series' : 'movie',
          yearNum
        );

        const rawDesc = Array.isArray(doc.description)
          ? doc.description[0]
          : doc.description;
        const synopsis =
          posterMeta.synopsis ||
          (rawDesc ? rawDesc.replace(/<[^>]+>/g, '').slice(0, 280) : 'Open-access film stream and torrent archive.');

        return {
          identifier: doc.identifier,
          title: cleanTitle,
          kind: kind === 'series' ? 'series' : 'movie',
          year: yearNum,
          synopsis,
          directorOrCreator:
            posterMeta.directorOrCreator ||
            (Array.isArray(doc.creator) ? doc.creator[0] : doc.creator) ||
            'Public Domain Archive',
          posterUrl:
            posterMeta.posterUrl ||
            `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          downloads: doc.downloads ?? 0,
          streamSources: streams,
          torrentInfo: torrent
            ? {
                torrentUrl: torrent.torrentUrl,
                filename: torrent.filename,
                sizeBytes: torrent.sizeBytes,
                sourceName: 'Internet Archive BitTorrent',
              }
            : undefined,
        };
      })
    );

    const playable = enriched.filter((item) => item.streamSources.length > 0);
    res.json({ results: playable });
  });

  // 3. Proxy real Archive.org .torrent files cleanly as direct browser download
  app.get('/api/torrents/archive-file', async (req, res) => {
    const rawUrl = String(req.query.url ?? '');
    const requestedName = String(req.query.filename ?? 'vespera-archive.torrent')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim();

    if (!isAllowedRemoteMediaUrl(rawUrl) || !rawUrl.toLowerCase().includes('.torrent')) {
      res.status(400).json({ error: 'Invalid or unsupported torrent URL' });
      return;
    }

    try {
      const upstream = await fetch(rawUrl, {
        headers: { 'User-Agent': 'VesperaMediaApp/1.0' },
      });
      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Could not retrieve torrent file from upstream' });
        return;
      }

      const safeFilename = requestedName.endsWith('.torrent')
        ? requestedName
        : `${requestedName}.torrent`;

      res.setHeader('Content-Type', 'application/x-bittorrent');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      const len = upstream.headers.get('content-length');
      if (len) res.setHeader('Content-Length', len);

      const nodeStream = Readable.fromWeb(upstream.body as never);
      pipeline(nodeStream, res, (err) => {
        if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE' && err.name !== 'AbortError') {
          if (!res.headersSent) {
            res.status(502).json({ error: 'Failed to download torrent file' });
          } else if (!res.destroyed) {
            res.destroy();
          }
        }
      });
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Failed to download torrent file' });
      }
    }
  });

  // 4. Generate spec-compliant BEP-19 WebSeed .torrent + magnet URI for any library/stream item
  app.all('/api/torrents/generate', (req, res) => {
    const sourceObj = req.method === 'POST' ? req.body ?? {} : req.query;
    const name = String(sourceObj.name ?? 'vespera-title.mp4').trim();
    const lengthBytes = Number(sourceObj.lengthBytes) || 157_286_400;
    const streamUrl = sourceObj.streamUrl ? String(sourceObj.streamUrl) : undefined;
    const format = String(sourceObj.format ?? (req.method === 'POST' ? 'json' : 'file'));

    const origin = `${req.protocol}://${req.get('host')}`;
    const webSeedUrl =
      streamUrl && isAllowedRemoteMediaUrl(streamUrl)
        ? `${origin}/api/download/stream?url=${encodeURIComponent(streamUrl)}&filename=${encodeURIComponent(name)}&download=1`
        : undefined;

    const generated = buildWebSeedTorrent({
      name,
      lengthBytes,
      webSeedUrl,
      comment: `Vespera Fast WebSeed Torrent — ${name}`,
    });

    if (format === 'json') {
      res.json({
        infoHash: generated.infoHash,
        magnetUri: generated.magnetUri,
        filename: generated.filename,
        downloadUrl: `/api/torrents/generate?name=${encodeURIComponent(name)}&lengthBytes=${lengthBytes}${
          streamUrl ? `&streamUrl=${encodeURIComponent(streamUrl)}` : ''
        }&format=file`,
      });
      return;
    }

    res.setHeader('Content-Type', 'application/x-bittorrent');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${generated.filename}"`
    );
    res.setHeader('Content-Length', String(generated.torrentBuffer.byteLength));
    res.send(generated.torrentBuffer);
  });

  // 5. Probe stream metadata (totalBytes, Range capability) for Fast Parallel Downloader
  app.get('/api/download/probe', async (req, res) => {
    const rawUrl = String(req.query.url ?? '');
    if (!isAllowedRemoteMediaUrl(rawUrl)) {
      res.status(400).json({ error: 'Invalid media stream URL' });
      return;
    }

    try {
      const probeRes = await fetch(rawUrl, {
        headers: {
          Range: 'bytes=0-0',
          'User-Agent': 'VesperaMediaApp/1.0',
        },
      });
      const contentRange = probeRes.headers.get('content-range');
      let totalBytes = 0;
      if (contentRange) {
        const match = contentRange.match(/\/(\d+)$/);
        if (match) totalBytes = Number(match[1]);
      }
      if (!totalBytes) {
        totalBytes = Number(probeRes.headers.get('content-length') ?? 0) || 0;
      }
      // Cancel upstream body right away
      await probeRes.body?.cancel().catch(() => {});

      res.json({
        totalBytes,
        acceptRanges: probeRes.status === 206 || probeRes.headers.get('accept-ranges') === 'bytes',
        contentType: probeRes.headers.get('content-type') || 'video/mp4',
      });
    } catch {
      res.status(502).json({ error: 'Could not probe media stream' });
    }
  });

  // 6. High-throughput HTTP Range streaming / direct fast download proxy
  app.get('/api/download/stream', async (req, res) => {
    const rawUrl = String(req.query.url ?? '');
    const isDownload = req.query.download === '1';
    const filename = String(req.query.filename ?? 'vespera-video.mp4')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim();

    if (!isAllowedRemoteMediaUrl(rawUrl)) {
      res.status(400).json({ error: 'Unsupported media URL' });
      return;
    }

    const abortController = new AbortController();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        clientClosed = true;
        abortController.abort();
      }
    });

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'VesperaMediaApp/1.0',
      };
      if (req.headers.range) {
        headers.Range = String(req.headers.range);
      }

      const upstream = await fetch(rawUrl, {
        headers,
        signal: abortController.signal,
      });

      if (clientClosed) {
        await upstream.body?.cancel().catch(() => {});
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({ error: 'Upstream video unavailable' });
        return;
      }

      res.status(upstream.status);
      res.setHeader(
        'Content-Type',
        upstream.headers.get('content-type') || 'video/mp4'
      );
      res.setHeader('Accept-Ranges', 'bytes');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (isDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      }

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body as never);
        pipeline(nodeStream, res, (err) => {
          if (
            err &&
            err.code !== 'ERR_STREAM_PREMATURE_CLOSE' &&
            err.code !== 'ECONNRESET' &&
            err.name !== 'AbortError'
          ) {
            if (!res.destroyed) {
              res.destroy();
            }
          }
        });
      } else {
        res.end();
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError' && !res.headersSent) {
        res.status(502).json({ error: 'Stream relay error' });
      }
    }
  });

  // Mount Vite middleware in development, or static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build missing');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vespera server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
