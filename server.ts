import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  extractArchiveTorrent,
  isAllowedRemoteMediaUrl,
  isExactTitleMatch,
  normalizeArchiveFilesToStreams,
  normalizeReleaseTitle,
  pickBestItunesMovie,
  pickBestTvmazeShow,
  pickBestWikipediaPoster,
  titlesMatchClosely,
  type ArchiveFileEntry,
  type ItunesMovieDoc,
  type TvMazeShowEntry,
  type WikipediaQueryPage,
} from './src/utils/metadataResolvers.ts';
import {
  fetchTmdbFullDetails,
  fetchTmdbUpdatesFeed,
  resolvePosterViaTmdb,
  searchTmdbCatalog,
} from './src/utils/tmdbService.ts';
import { buildWebSeedTorrent } from './src/utils/torrentBuilder.ts';
import {
  parseMagnetUri,
  unwrapStreamTargetUrl,
} from './src/utils/magnetEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TMDB_API_KEY = (process.env.TMDB_API_KEY ?? '').trim();

interface PosterResult {
  posterUrl: string | null;
  backdropUrl?: string;
  tmdbId?: number;
  synopsis?: string;
  year?: number;
  genres?: string[];
  rating?: number;
  directorOrCreator?: string;
  durationSeconds?: number;
  trailerKey?: string;
  source: string;
}

const posterCache = new Map<string, PosterResult>();
const tmdbUpdatesCache = new Map<
  string,
  { expiresAt: number; payload: Awaited<ReturnType<typeof fetchTmdbUpdatesFeed>> }
>();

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

  // Primary source: TMDB API v3
  if (TMDB_API_KEY) {
    const tmdbMatch = await resolvePosterViaTmdb(title, kind, year, TMDB_API_KEY);
    if (tmdbMatch?.posterUrl) {
      result = tmdbMatch;
      posterCache.set(cacheKey, result);
      return result;
    }
  }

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

  // 1b. Fetch up-to-date TMDB trending, now playing, on the air, upcoming & popular movies and TV series
  app.get('/api/tmdb/updates', async (req, res) => {
    if (!TMDB_API_KEY) {
      res.status(503).json({ error: 'TMDB API key not configured', items: [] });
      return;
    }
    const rawCat = String(req.query.category ?? 'all');
    const category =
      rawCat === 'movie'
        ? 'movie'
        : rawCat === 'series'
        ? 'series'
        : rawCat === 'upcoming'
        ? 'upcoming'
        : 'all';
    const pageRaw = Number(req.query.page);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.min(20, Math.floor(pageRaw)) : 1;
    const force = req.query.force === '1';

    const cacheKey = `${category}:${page}`;
    const cached = tmdbUpdatesCache.get(cacheKey);
    if (!force && cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const payload = await fetchTmdbUpdatesFeed(TMDB_API_KEY, category, page);
    tmdbUpdatesCache.set(cacheKey, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      payload,
    });
    res.json(payload);
  });

  // 1c. Live TMDB search across all movies & TV series
  app.get('/api/tmdb/search', async (req, res) => {
    if (!TMDB_API_KEY) {
      res.status(503).json({ error: 'TMDB API key not configured', results: [] });
      return;
    }
    const q = String(req.query.q ?? '').trim();
    const rawKind = String(req.query.kind ?? 'all');
    const kind =
      rawKind === 'movie' ? 'movie' : rawKind === 'series' ? 'series' : 'all';
    const pageRaw = Number(req.query.page);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.min(10, Math.floor(pageRaw)) : 1;
    const results = await searchTmdbCatalog(q, kind, TMDB_API_KEY, page);
    res.json({ results, page });
  });

  // 1d. Fetch full TMDB movie or TV series details (credits, trailer, seasons & episodes)
  app.get('/api/tmdb/details', async (req, res) => {
    if (!TMDB_API_KEY) {
      res.status(503).json({ error: 'TMDB API key not configured' });
      return;
    }
    const tmdbId = Number(req.query.id);
    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Invalid TMDB id' });
      return;
    }
    const details = await fetchTmdbFullDetails(tmdbId, kind, TMDB_API_KEY);
    if (!details) {
      res.status(404).json({ error: 'TMDB title not found' });
      return;
    }
    res.json(details);
  });

  // 2. Discover online movies & TV series (TMDB modern catalog + verified modern open-access multi-res streams & .torrent files)
  app.get('/api/discover/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const kind =
      req.query.kind === 'series'
        ? 'series'
        : req.query.kind === 'movie'
        ? 'movie'
        : 'all';

    const safeQ = q.replace(/"/g, '').trim();

    const archiveSearchPromise = safeQ
      ? fetchJsonWithTimeout<{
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
        }>(
          `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
            kind === 'series'
              ? `mediatype:movies AND format:MPEG4 AND (subject:television OR subject:series OR title:("${safeQ}")) AND title:("${safeQ}") AND year:[2015 TO 2030]`
              : `mediatype:movies AND format:MPEG4 AND title:("${safeQ}") AND year:[2015 TO 2030]`
          )}&fl[]=identifier,title,year,description,creator,downloads&sort[]=downloads+desc&rows=5&output=json`,
          7000
        )
      : Promise.resolve(null);

    const [searchJson, tmdbItems] = await Promise.all([
      archiveSearchPromise,
      TMDB_API_KEY
        ? searchTmdbCatalog(q, kind, TMDB_API_KEY)
        : Promise.resolve([]),
    ]);

    const docs = searchJson?.response?.docs ?? [];
    const enrichedArchive = await Promise.all(
      docs.map(async (doc) => {
        const cleanTitle = String(doc.title || doc.identifier).trim();
        const yearNum = Number(doc.year) || 0;
        if (yearNum < 2015) return null;
        if (safeQ && !titlesMatchClosely(cleanTitle, safeQ)) return null;

        const posterMeta = TMDB_API_KEY
          ? await resolvePosterViaTmdb(
              cleanTitle,
              kind === 'series' ? 'series' : 'movie',
              yearNum,
              TMDB_API_KEY
            )
          : null;
        if (
          !posterMeta?.tmdbId ||
          !posterMeta.posterUrl ||
          !posterMeta.trailerKey ||
          (posterMeta.year ?? yearNum) < 2015
        ) {
          return null;
        }

        const meta = await fetchJsonWithTimeout<{ files?: ArchiveFileEntry[] }>(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
          7000
        );
        const files = meta?.files ?? [];
        const streams = normalizeArchiveFilesToStreams(files, doc.identifier);
        if (streams.length === 0) return null;
        const torrent = extractArchiveTorrent(files, doc.identifier);

        return {
          identifier: doc.identifier,
          tmdbId: posterMeta.tmdbId,
          title: cleanTitle,
          kind: kind === 'series' ? ('series' as const) : ('movie' as const),
          year: posterMeta.year ?? yearNum,
          rating: posterMeta.rating,
          genres: posterMeta.genres,
          synopsis:
            posterMeta.synopsis || 'Modern TMDB-verified stream and torrent archive.',
          directorOrCreator: posterMeta.directorOrCreator || 'TMDB Cinema',
          posterUrl: posterMeta.posterUrl,
          backdropImage: posterMeta.backdropUrl,
          trailerKey: posterMeta.trailerKey,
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

    const playableArchive = enrichedArchive.filter(
      (item): item is NonNullable<typeof item> => item !== null
    );

    const archiveTmdbSet = new Set(
      playableArchive.map((a) => `${a.kind}:${a.tmdbId}`)
    );

    const tmdbFormatted = tmdbItems
      .filter((t) => !archiveTmdbSet.has(`${t.kind}:${t.tmdbId}`))
      .map((t) => ({
        identifier: t.id,
        tmdbId: t.tmdbId,
        title: t.title,
        kind: t.kind,
        year: t.year,
        releaseDate: t.releaseDate,
        isUpcoming: t.isUpcoming,
        rating: t.rating,
        genres: t.genres,
        synopsis: t.synopsis,
        directorOrCreator: t.directorOrCreator,
        posterUrl: t.posterUrl,
        backdropImage: t.backdropImage,
        trailerKey: t.trailerKey,
        downloads: 0,
        streamSources: [],
        torrentInfo: undefined,
      }));

    res.json({
      results: [...playableArchive, ...tmdbFormatted],
    });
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

  // 4b. Search open-access BitTorrent & WebSeed streams for a movie or TV series episode
  app.get('/api/torrents/exact-match', async (req, res) => {
    const title = String(req.query.title ?? '').trim();
    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    const yearNum = Number(req.query.year) || undefined;
    const seasonNum = Number(req.query.season) || undefined;
    const episodeNum = Number(req.query.episode) || undefined;

    if (!title) {
      res.status(400).json({ error: 'Missing title parameter' });
      return;
    }

    const epObj =
      seasonNum && episodeNum
        ? { season: seasonNum, episode: episodeNum }
        : undefined;
    const epTag = epObj
      ? ` S${String(epObj.season).padStart(2, '0')}E${String(epObj.episode).padStart(2, '0')}`
      : '';
    const safeTitle = normalizeReleaseTitle(title).replace(/"/g, '').trim();

    if (safeTitle) {
      const archiveSearch = await fetchJsonWithTimeout<{
        response?: {
          docs?: Array<{ identifier: string; title?: string; year?: number | string }>;
        };
      }>(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
          `mediatype:movies AND format:MPEG4 AND title:("${safeTitle}${epTag ? ` ${epTag.trim()}` : ''}")`
        )}&fl[]=identifier,title,year&sort[]=downloads+desc&rows=5&output=json`,
        6000
      );

      for (const doc of archiveSearch?.response?.docs ?? []) {
        const docTitle = String(doc.title || doc.identifier);
        if (!titlesMatchClosely(docTitle, title)) {
          continue;
        }
        const meta = await fetchJsonWithTimeout<{ files?: ArchiveFileEntry[] }>(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
          6000
        );
        const streams = normalizeArchiveFilesToStreams(meta?.files ?? [], doc.identifier);
        const torrent = extractArchiveTorrent(meta?.files ?? [], doc.identifier);
        if (streams.length > 0 || torrent) {
          res.json({
            exactMatchFound: true,
            matchedTitle: docTitle,
            archiveIdentifier: doc.identifier,
            streamSources: streams,
            torrentInfo: torrent
              ? {
                  torrentUrl: torrent.torrentUrl,
                  filename: torrent.filename,
                  sizeBytes: torrent.sizeBytes,
                  sourceName: 'Internet Archive BitTorrent',
                }
              : undefined,
            sourceNote: `WebTorrent open-access source found for "${docTitle}".`,
          });
          return;
        }
      }
    }

    const tmdbInfo = TMDB_API_KEY
      ? await resolvePosterViaTmdb(title, kind, yearNum, TMDB_API_KEY)
      : null;

    res.json({
      exactMatchFound: false,
      streamSources: [],
      trailerKey: tmdbInfo?.trailerKey,
      sourceNote: `No public open-access .torrent indexed for "${title}${epTag}". Paste a magnet:? link or attach a .torrent file to stream and download via WebTorrent.`,
    });
  });

  // 4c. Resolve any BitTorrent magnet URI for WebTorrent streaming & download
  app.post('/api/torrents/magnet-resolve', async (req, res) => {
    const magnetUri = String(req.body?.magnetUri ?? '').trim();
    const expectedTitle = String(req.body?.expectedTitle ?? '').trim();

    const parsed = parseMagnetUri(magnetUri);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid magnet:?xt=urn:btih:... URI' });
      return;
    }

    for (const seed of parsed.webSeeds) {
      const candidate = unwrapStreamTargetUrl(seed);
      if (isAllowedRemoteMediaUrl(candidate)) {
        res.json({
          valid: true,
          mode: 'webseed',
          infoHash: parsed.infoHash,
          displayName: parsed.displayName,
          trackers: parsed.trackers,
          streamUrl: candidate,
        });
        return;
      }
    }

    const targetTitle = normalizeReleaseTitle(parsed.displayName) || expectedTitle;
    if (targetTitle) {
      const archiveSearch = await fetchJsonWithTimeout<{
        response?: {
          docs?: Array<{ identifier: string; title?: string; year?: number | string }>;
        };
      }>(
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
          `mediatype:movies AND format:MPEG4 AND title:("${targetTitle.replace(/"/g, '')}")`
        )}&fl[]=identifier,title,year&sort[]=downloads+desc&rows=5&output=json`,
        6000
      );
      for (const doc of archiveSearch?.response?.docs ?? []) {
        const docTitle = String(doc.title || doc.identifier);
        if (!titlesMatchClosely(docTitle, targetTitle)) {
          continue;
        }
        const meta = await fetchJsonWithTimeout<{ files?: ArchiveFileEntry[] }>(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
          6000
        );
        const streams = normalizeArchiveFilesToStreams(meta?.files ?? [], doc.identifier);
        if (streams.length > 0) {
          res.json({
            valid: true,
            mode: 'archive-match',
            infoHash: parsed.infoHash,
            displayName: parsed.displayName,
            trackers: parsed.trackers,
            streamUrl: streams[0].url,
            streamSources: streams,
          });
          return;
        }
      }
    }

    res.json({
      valid: true,
      mode: 'p2p-only',
      infoHash: parsed.infoHash,
      displayName: parsed.displayName,
      trackers: parsed.trackers,
      message:
        'Ready for live browser P2P streaming & download via WebTorrent.',
    });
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
