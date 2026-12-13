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
} from '../../src/utils/metadataResolvers.ts';
import {
  fetchTmdbFullDetails,
  fetchTmdbUpdatesFeed,
  resolvePosterViaTmdb,
  searchTmdbCatalog,
} from '../../src/utils/tmdbService.ts';
import { buildWebSeedTorrent } from '../../src/utils/torrentBuilder.ts';
import {
  parseMagnetUri,
  unwrapStreamTargetUrl,
} from '../../src/utils/magnetEngine.ts';

type PagesContext = {
  request: Request;
  env?: { TMDB_API_KEY?: string };
  next: () => Promise<Response>;
};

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

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'VesperaMediaApp/1.0' },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolvePosterMetadata(
  title: string,
  kind: 'movie' | 'series',
  year?: number,
  tmdbApiKey = ''
): Promise<PosterResult> {
  const cacheKey = `${kind}:${title.toLowerCase()}:${year ?? ''}`;
  const cached = posterCache.get(cacheKey);
  if (cached) return cached;

  let result: PosterResult = { posterUrl: null, source: 'none' };

  if (tmdbApiKey) {
    const tmdbMatch = await resolvePosterViaTmdb(title, kind, year, tmdbApiKey);
    if (tmdbMatch?.posterUrl) {
      result = tmdbMatch;
      posterCache.set(cacheKey, result);
      return result;
    }
  }

  if (kind === 'series') {
    const data = await fetchJsonWithTimeout<TvMazeShowEntry[]>(
      `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`
    );
    const match = data ? pickBestTvmazeShow(data, title) : null;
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
    const data = await fetchJsonWithTimeout<{ results?: ItunesMovieDoc[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        title
      )}&media=movie&country=US&limit=6`
    );
    const match = data?.results ? pickBestItunesMovie(data.results, title, year) : null;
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
    const match = pickBestWikipediaPoster(wikiJson?.query?.pages, title);
    if (match) {
      result = {
        posterUrl: match.posterUrl,
        synopsis: match.synopsis,
        year,
        source: 'wikipedia',
      };
    }
  }

  if (!result.posterUrl) {
    const archiveSearch = await fetchJsonWithTimeout<{
      response?: { docs?: Array<{ identifier?: string; title?: string; year?: number }> };
    }>(
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
        `mediatype:movies AND title:"${title.replace(/"/g, '')}"`
      )}&fl[]=identifier,title,year&sort[]=downloads+desc&rows=5&output=json`
    );
    const doc = (archiveSearch?.response?.docs ?? []).find(
      (item) =>
        item.identifier &&
        item.title &&
        item.title.toLowerCase().includes(title.trim().toLowerCase())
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

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function errorResponse(message: string, status: number): Response {
  return json({ error: message }, status);
}

async function handleDiscoverSearch(url: URL, tmdbApiKey = ''): Promise<Response> {
  const query = (url.searchParams.get('q') ?? '').trim();
  const kindParam = url.searchParams.get('kind');
  const kind =
    kindParam === 'series' ? 'series' : kindParam === 'movie' ? 'movie' : 'all';
  const safeQ = query.replace(/"/g, '').trim();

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
    tmdbApiKey ? searchTmdbCatalog(query, kind, tmdbApiKey) : Promise.resolve([]),
  ]);

  const docs = searchJson?.response?.docs ?? [];
  const enrichedArchive = await Promise.all(
    docs.map(async (doc) => {
      const title = String(doc.title || doc.identifier).trim();
      const year = Number(doc.year) || 0;
      if (year < 2015) return null;
      if (safeQ && !titlesMatchClosely(title, safeQ)) return null;

      const posterMeta = tmdbApiKey
        ? await resolvePosterViaTmdb(
            title,
            kind === 'series' ? 'series' : 'movie',
            year,
            tmdbApiKey
          )
        : null;
      if (
        !posterMeta?.tmdbId ||
        !posterMeta.posterUrl ||
        !posterMeta.trailerKey ||
        (posterMeta.year ?? year) < 2015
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
        title,
        kind: kind === 'series' ? ('series' as const) : ('movie' as const),
        year: posterMeta.year ?? year,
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

  return json({
    results: [...playableArchive, ...tmdbFormatted],
  });
}

async function handleArchiveTorrent(url: URL): Promise<Response> {
  const remoteUrl = url.searchParams.get('url') ?? '';
  if (!isAllowedRemoteMediaUrl(remoteUrl) || !remoteUrl.toLowerCase().includes('.torrent')) {
    return errorResponse('Invalid or unsupported torrent URL', 400);
  }

  try {
    const upstream = await fetch(remoteUrl, {
      headers: { 'User-Agent': 'VesperaMediaApp/1.0' },
    });
    if (!upstream.ok || !upstream.body) {
      return errorResponse('Could not retrieve torrent file from upstream', 502);
    }

    const requestedName = (url.searchParams.get('filename') ?? 'vespera-archive.torrent')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim();
    const filename = requestedName.endsWith('.torrent')
      ? requestedName
      : `${requestedName}.torrent`;
    const headers = new Headers({
      'Content-Type': 'application/x-bittorrent',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    const length = upstream.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new Response(upstream.body, { headers });
  } catch {
    return errorResponse('Failed to download torrent file', 502);
  }
}

async function handleTorrentGenerate(request: Request, url: URL): Promise<Response> {
  let source: Record<string, unknown>;
  if (request.method === 'POST') {
    try {
      const body: unknown = await request.json();
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return errorResponse('Expected a JSON object', 400);
      }
      source = Object.fromEntries(Object.entries(body));
    } catch {
      return errorResponse('Invalid JSON body', 400);
    }
  } else {
    source = Object.fromEntries(url.searchParams);
  }
  const name = String(source.name ?? 'vespera-title.mp4').trim();
  const lengthBytes = Number(source.lengthBytes) || 157_286_400;
  const streamUrl = source.streamUrl ? String(source.streamUrl) : undefined;
  const format = String(source.format ?? (request.method === 'POST' ? 'json' : 'file'));
  const webSeedUrl =
    streamUrl && isAllowedRemoteMediaUrl(streamUrl)
      ? `${url.origin}/api/download/stream?url=${encodeURIComponent(
          streamUrl
        )}&filename=${encodeURIComponent(name)}&download=1`
      : undefined;
  const generated = buildWebSeedTorrent({
    name,
    lengthBytes,
    webSeedUrl,
    comment: `Vespera Fast WebSeed Torrent — ${name}`,
  });

  if (format === 'json') {
    return json({
      infoHash: generated.infoHash,
      magnetUri: generated.magnetUri,
      filename: generated.filename,
      downloadUrl: `/api/torrents/generate?name=${encodeURIComponent(
        name
      )}&lengthBytes=${lengthBytes}${
        streamUrl ? `&streamUrl=${encodeURIComponent(streamUrl)}` : ''
      }&format=file`,
    });
  }

  return new Response(Uint8Array.from(generated.torrentBuffer), {
    headers: {
      'Content-Type': 'application/x-bittorrent',
      'Content-Disposition': `attachment; filename="${generated.filename}"`,
      'Content-Length': String(generated.torrentBuffer.byteLength),
    },
  });
}

async function handleExactMatch(url: URL, tmdbApiKey = ''): Promise<Response> {
  const title = (url.searchParams.get('title') ?? '').trim();
  const kind = url.searchParams.get('kind') === 'series' ? 'series' : 'movie';
  const yearNum = Number(url.searchParams.get('year')) || undefined;
  const isUpcoming = url.searchParams.get('isUpcoming') === '1';
  const seasonNum = Number(url.searchParams.get('season')) || undefined;
  const episodeNum = Number(url.searchParams.get('episode')) || undefined;

  if (!title) return errorResponse('Missing title parameter', 400);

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
        return json({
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
      }
    }
  }

  const tmdbInfo = tmdbApiKey
    ? await resolvePosterViaTmdb(title, kind, yearNum, tmdbApiKey)
    : null;

  return json({
    exactMatchFound: false,
    streamSources: [],
    trailerKey: tmdbInfo?.trailerKey,
    sourceNote: `No public open-access .torrent indexed for "${title}${epTag}". Paste a magnet:? link or attach a .torrent file to stream and download via WebTorrent.`,
  });
}

async function handleMagnetResolve(request: Request): Promise<Response> {
  let body: {
    magnetUri?: string;
    expectedTitle?: string;
    expectedYear?: number;
    season?: number;
    episode?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }
  const magnetUri = String(body?.magnetUri ?? '').trim();
  const expectedTitle = String(body?.expectedTitle ?? '').trim();

  const parsed = parseMagnetUri(magnetUri);
  if (!parsed) {
    return errorResponse('Invalid magnet:?xt=urn:btih:... URI', 400);
  }

  for (const seed of parsed.webSeeds) {
    const candidate = unwrapStreamTargetUrl(seed);
    if (isAllowedRemoteMediaUrl(candidate)) {
      return json({
        valid: true,
        mode: 'webseed',
        infoHash: parsed.infoHash,
        displayName: parsed.displayName,
        trackers: parsed.trackers,
        streamUrl: candidate,
      });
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
        return json({
          valid: true,
          mode: 'archive-match',
          infoHash: parsed.infoHash,
          displayName: parsed.displayName,
          trackers: parsed.trackers,
          streamUrl: streams[0].url,
          streamSources: streams,
        });
      }
    }
  }

  return json({
    valid: true,
    mode: 'p2p-only',
    infoHash: parsed.infoHash,
    displayName: parsed.displayName,
    trackers: parsed.trackers,
    message:
      'Ready for live browser P2P streaming & download via WebTorrent.',
  });
}

async function handleProbe(url: URL): Promise<Response> {
  const remoteUrl = url.searchParams.get('url') ?? '';
  if (!isAllowedRemoteMediaUrl(remoteUrl)) {
    return errorResponse('Invalid media stream URL', 400);
  }

  try {
    const upstream = await fetch(remoteUrl, {
      headers: { Range: 'bytes=0-0', 'User-Agent': 'VesperaMediaApp/1.0' },
    });
    const contentRange = upstream.headers.get('content-range');
    const rangeMatch = contentRange?.match(/\/(\d+)$/);
    const totalBytes =
      (rangeMatch ? Number(rangeMatch[1]) : 0) ||
      Number(upstream.headers.get('content-length') ?? 0) ||
      0;
    await upstream.body?.cancel().catch(() => {});
    return json({
      totalBytes,
      acceptRanges:
        upstream.status === 206 || upstream.headers.get('accept-ranges') === 'bytes',
      contentType: upstream.headers.get('content-type') || 'video/mp4',
    });
  } catch {
    return errorResponse('Could not probe media stream', 502);
  }
}

async function handleStream(request: Request, url: URL): Promise<Response> {
  const remoteUrl = url.searchParams.get('url') ?? '';
  if (!isAllowedRemoteMediaUrl(remoteUrl)) {
    return errorResponse('Unsupported media URL', 400);
  }

  const headers = new Headers({ 'User-Agent': 'VesperaMediaApp/1.0' });
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);

  try {
    const upstream = await fetch(remoteUrl, {
      headers,
      signal: request.signal,
    });
    if (!upstream.ok && upstream.status !== 206) {
      return errorResponse('Upstream video unavailable', upstream.status);
    }

    const responseHeaders = new Headers({
      'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
      'Accept-Ranges': 'bytes',
    });
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) responseHeaders.set('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) responseHeaders.set('Content-Range', contentRange);
    if (url.searchParams.get('download') === '1') {
      const filename = (url.searchParams.get('filename') ?? 'vespera-video.mp4')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim();
      responseHeaders.set('Content-Disposition', `attachment; filename="${filename}"`);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    if (request.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    return errorResponse('Stream relay error', 502);
  }
}

async function handleMetadataPoster(url: URL, tmdbApiKey = ''): Promise<Response> {
  const title = (url.searchParams.get('title') ?? '').trim();
  const kind = url.searchParams.get('kind') === 'series' ? 'series' : 'movie';
  const yearValue = Number(url.searchParams.get('year'));
  const year = Number.isFinite(yearValue) && yearValue > 1880 ? yearValue : undefined;
  if (!title) return errorResponse('Missing title parameter', 400);
  return json(await resolvePosterMetadata(title, kind, year, tmdbApiKey));
}

export async function onRequest({ request, env, next }: PagesContext): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return next();
  const tmdbApiKey = (env?.TMDB_API_KEY ?? '').trim();

  if (url.pathname === '/api/metadata/poster' && request.method === 'GET') {
    return handleMetadataPoster(url, tmdbApiKey);
  }
  if (url.pathname === '/api/tmdb/updates' && request.method === 'GET') {
    if (!tmdbApiKey) return errorResponse('TMDB API key not configured', 503);
    const categoryParam = url.searchParams.get('category');
    const category =
      categoryParam === 'movie'
        ? 'movie'
        : categoryParam === 'series'
        ? 'series'
        : categoryParam === 'upcoming'
        ? 'upcoming'
        : 'all';
    const pageRaw = Number(url.searchParams.get('page'));
    const page =
      Number.isFinite(pageRaw) && pageRaw >= 1
        ? Math.min(20, Math.floor(pageRaw))
        : 1;
    return json(await fetchTmdbUpdatesFeed(tmdbApiKey, category, page));
  }
  if (url.pathname === '/api/tmdb/search' && request.method === 'GET') {
    if (!tmdbApiKey) {
      return errorResponse('TMDB API key not configured', 503);
    }
    const q = (url.searchParams.get('q') ?? '').trim();
    const rawKind = url.searchParams.get('kind');
    const kind =
      rawKind === 'movie' ? 'movie' : rawKind === 'series' ? 'series' : 'all';
    const pageRaw = Number(url.searchParams.get('page'));
    const page =
      Number.isFinite(pageRaw) && pageRaw >= 1
        ? Math.min(10, Math.floor(pageRaw))
        : 1;
    const results = await searchTmdbCatalog(q, kind, tmdbApiKey, page);
    return json({ results, page });
  }
  if (url.pathname === '/api/tmdb/details' && request.method === 'GET') {
    if (!tmdbApiKey) return errorResponse('TMDB API key not configured', 503);
    const tmdbId = Number(url.searchParams.get('id'));
    const kind = url.searchParams.get('kind') === 'series' ? 'series' : 'movie';
    if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
      return errorResponse('Invalid TMDB id', 400);
    }
    const details = await fetchTmdbFullDetails(tmdbId, kind, tmdbApiKey);
    if (!details) return errorResponse('TMDB title not found', 404);
    return json(details);
  }
  if (url.pathname === '/api/discover/search' && request.method === 'GET') {
    return handleDiscoverSearch(url, tmdbApiKey);
  }
  if (url.pathname === '/api/torrents/archive-file' && request.method === 'GET') {
    return handleArchiveTorrent(url);
  }
  if (
    url.pathname === '/api/torrents/generate' &&
    (request.method === 'GET' || request.method === 'POST')
  ) {
    return handleTorrentGenerate(request, url);
  }
  if (url.pathname === '/api/torrents/exact-match' && request.method === 'GET') {
    return handleExactMatch(url, tmdbApiKey);
  }
  if (url.pathname === '/api/torrents/magnet-resolve' && request.method === 'POST') {
    return handleMagnetResolve(request);
  }
  if (url.pathname === '/api/download/probe' && request.method === 'GET') {
    return handleProbe(url);
  }
  if (url.pathname === '/api/download/stream' && request.method === 'GET') {
    return handleStream(request, url);
  }

  return errorResponse('Not found', 404);
}
