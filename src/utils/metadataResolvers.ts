export interface ResolvedStreamSource {
  label: string;
  resolutionHeight: number;
  url: string;
  format: string;
  sizeBytes?: number;
  bitrateMbps?: number;
}

export interface ArchiveFileEntry {
  name?: string;
  format?: string;
  size?: string | number;
  height?: string | number;
}

export interface ResolvedArchiveTorrent {
  filename: string;
  torrentUrl: string;
  sizeBytes?: number;
}

const ALLOWED_MEDIA_HOSTS = [
  'archive.org',
  'static.tvmaze.com',
  'api.tvmaze.com',
  'itunes.apple.com',
  'download.blender.org',
  'commondatastorage.googleapis.com',
  'upload.wikimedia.org',
  'image.tmdb.org',
];

export function isAllowedRemoteMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_MEDIA_HOSTS.some(
      (allowed) =>
        host === allowed ||
        host.endsWith(`.${allowed}`) ||
        host.endsWith('.mzstatic.com') ||
        host.endsWith('.archive.org')
    );
  } catch {
    return false;
  }
}

function inferHeightFromFilenameAndMeta(name: string, metaHeight?: string | number): number {
  const numericMeta = Number(metaHeight);
  const lower = name.toLowerCase().replace(/[._-]+/g, ' ');
  if (/\b(2160p|4k|uhd)\b/.test(lower) || lower.includes('2048')) return 2160;
  if (/\b1080p?\b/.test(lower) || numericMeta >= 1000) return 1080;
  if (/\b720p?\b/.test(lower) || (numericMeta >= 700 && numericMeta < 1000)) return 720;
  if (/\b480p?\b/.test(lower) || (numericMeta >= 450 && numericMeta < 700)) return 480;
  if (/\b360p?\b/.test(lower) || (numericMeta >= 320 && numericMeta < 450)) return 360;
  if (lower.includes('512kb') || (numericMeta > 0 && numericMeta < 320)) return 240;
  return Number.isFinite(numericMeta) && numericMeta > 0 ? numericMeta : 480;
}

export function resolutionLabelForHeight(height: number): string {
  if (height >= 2160) return '2160p 4K';
  if (height >= 1080) return '1080p Full HD';
  if (height >= 720) return '720p HD';
  if (height >= 480) return '480p SD';
  if (height >= 360) return '360p';
  return '240p';
}

export function normalizeArchiveFilesToStreams(
  files: ArchiveFileEntry[],
  identifier: string
): ResolvedStreamSource[] {
  const candidates = files.filter((f) => {
    if (!f.name) return false;
    const lower = f.name.toLowerCase();
    // Prioritize browser-playable MP4 / WebM streams, exclude thumb artifacts
    if (!/\.(mp4|webm)$/i.test(lower)) return false;
    if (lower.includes('.thumbs/')) return false;
    // Skip redundant device-specific variants when general files exist
    if (/(ipod|psp|iphone)\.mp4$/i.test(lower)) return false;
    return true;
  });

  const byTier = new Map<string, ResolvedStreamSource>();

  for (const file of candidates) {
    const name = file.name!;
    const height = inferHeightFromFilenameAndMeta(name, file.height);
    const label = resolutionLabelForHeight(height);
    const sizeBytes = file.size ? Number(file.size) : undefined;
    const url = `https://archive.org/download/${encodeURIComponent(identifier)}/${name
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;

    const isMp4 = name.toLowerCase().endsWith('.mp4');
    const isStereo = !name.toLowerCase().includes('512kb');

    const candidate: ResolvedStreamSource = {
      label,
      resolutionHeight: height,
      url,
      format: isMp4 ? 'MP4 (H.264)' : 'WebM',
      sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : undefined,
      bitrateMbps:
        height >= 2160
          ? 14.5
          : height >= 1080
          ? 6.2
          : height >= 720
          ? 3.4
          : height >= 480
          ? 1.6
          : 0.7,
    };

    const existing = byTier.get(label);
    if (!existing) {
      byTier.set(label, candidate);
    } else if (isMp4 && isStereo && !existing.url.toLowerCase().endsWith('.mp4')) {
      byTier.set(label, candidate);
    }
  }

  return Array.from(byTier.values()).sort(
    (a, b) => b.resolutionHeight - a.resolutionHeight
  );
}

export function extractArchiveTorrent(
  files: ArchiveFileEntry[],
  identifier: string
): ResolvedArchiveTorrent | undefined {
  const torrentFile = files.find(
    (f) =>
      f.name &&
      (f.name.toLowerCase().endsWith('.torrent') ||
        f.format?.toLowerCase().includes('bittorrent'))
  );
  if (!torrentFile?.name) return undefined;

  const sizeBytes = torrentFile.size ? Number(torrentFile.size) : undefined;
  return {
    filename: torrentFile.name.split('/').pop() || `${identifier}.torrent`,
    torrentUrl: `https://archive.org/download/${encodeURIComponent(
      identifier
    )}/${torrentFile.name.split('/').map(encodeURIComponent).join('/')}`,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : undefined,
  };
}

export interface ItunesMovieDoc {
  trackName?: string;
  releaseDate?: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
  longDescription?: string;
  artistName?: string;
}

export function pickBestItunesMovie(
  results: ItunesMovieDoc[],
  queryTitle: string,
  targetYear?: number
): { posterUrl: string; synopsis?: string; director?: string; year?: number } | null {
  if (!results.length) return null;
  const qLower = queryTitle.trim().toLowerCase();

  const scored = results
    .filter((r) => Boolean(r.artworkUrl100))
    .map((r) => {
      const nameLower = (r.trackName ?? '').toLowerCase();
      let score = 0;
      if (nameLower === qLower) score += 100;
      else if (nameLower.includes(qLower) || qLower.includes(nameLower)) score += 50;

      const relYear = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined;
      if (targetYear && relYear && Math.abs(relYear - targetYear) <= 1) {
        score += 30;
      }
      return { r, score, relYear };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || !best.r.artworkUrl100) return null;

  const highResUrl = best.r.artworkUrl100.replace(/\/\d+x\d+bb\./i, '/600x900bb.');
  return {
    posterUrl: highResUrl,
    synopsis: best.r.longDescription,
    director: best.r.artistName,
    year: best.relYear,
  };
}

export interface TvMazeShowEntry {
  score?: number;
  show?: {
    id?: number;
    name?: string;
    premiered?: string;
    genres?: string[];
    rating?: { average?: number | null };
    summary?: string | null;
    image?: { medium?: string; original?: string } | null;
  };
}

export function stripHtmlTags(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function pickBestTvmazeShow(
  entries: TvMazeShowEntry[],
  queryTitle: string
): {
  posterUrl: string;
  year?: number;
  genres: string[];
  rating?: number;
  synopsis?: string;
  tvmazeId?: number;
} | null {
  if (!entries.length) return null;
  const qLower = queryTitle.trim().toLowerCase();

  const withImages = entries.filter((e) => e.show?.image?.original || e.show?.image?.medium);
  if (!withImages.length) return null;

  const sorted = [...withImages].sort((a, b) => {
    const aExact = (a.show?.name ?? '').toLowerCase() === qLower ? 100 : 0;
    const bExact = (b.show?.name ?? '').toLowerCase() === qLower ? 100 : 0;
    return bExact + (b.score ?? 0) - (aExact + (a.score ?? 0));
  });

  const best = sorted[0]?.show;
  if (!best) return null;
  const posterUrl = best.image?.original || best.image?.medium;
  if (!posterUrl) return null;

  return {
    posterUrl,
    year: best.premiered ? Number(best.premiered.slice(0, 4)) : undefined,
    genres: best.genres ?? [],
    rating: best.rating?.average ?? undefined,
    synopsis: stripHtmlTags(best.summary),
    tvmazeId: best.id,
  };
}

export interface WikipediaQueryPage {
  title?: string;
  thumbnail?: { source?: string };
  extract?: string;
}

export function normalizeReleaseTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\.(mp4|mkv|avi|mov|webm|m4v|torrent)$/i, '')
    .replace(/\b(2160p|1080p|720p|480p|4k|uhd|hdr10\+?|hdr|dv|dolby|vision|atmos|dts|aac|web-dl|webrip|bluray|bdrip|hdrip|remux|x265|x264|h265|h264|hevc|av1|yify|yts|eztv)\b/gi, ' ')
    .replace(/\bs\d{1,2}e\d{1,2}\b/gi, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isExactTitleMatch(
  candidateTitle: string,
  targetTitle: string,
  candidateYear?: number,
  targetYear?: number,
  episode?: { season: number; episode: number },
  requireYearMatch = false
): boolean {
  const normCandidate = normalizeReleaseTitle(candidateTitle);
  const normTarget = normalizeReleaseTitle(targetTitle);
  if (!normCandidate || !normTarget) return false;
  if (normCandidate !== normTarget) return false;

  if (requireYearMatch && targetYear && (!candidateYear || !Number.isFinite(candidateYear))) {
    return false;
  }

  if (
    candidateYear &&
    targetYear &&
    Number.isFinite(candidateYear) &&
    Number.isFinite(targetYear) &&
    Math.abs(candidateYear - targetYear) > 1
  ) {
    return false;
  }

  if (episode) {
    const epTag = new RegExp(
      `\\bs0?${episode.season}[\\s._-]*e0?${episode.episode}\\b`,
      'i'
    );
    const hasAnyEpTag = /\bs\d{1,2}[\s._-]*e\d{1,2}\b/i.test(candidateTitle);
    if (hasAnyEpTag && !epTag.test(candidateTitle)) {
      return false;
    }
  }

  return true;
}

export function titlesMatchClosely(candidateTitle: string, queryTitle: string): boolean {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const c = clean(candidateTitle);
  const q = clean(queryTitle);
  if (!c || !q) return false;
  if (c === q || c.includes(q)) return true;

  const qWords = q.split(' ').filter((w) => w.length >= 3);
  if (qWords.length === 0) return c === q;
  const matched = qWords.filter((w) => c.split(' ').includes(w));
  return matched.length === qWords.length;
}

export function pickBestWikipediaPoster(
  pages: Record<string, WikipediaQueryPage> | undefined,
  queryTitle: string
): { posterUrl: string; synopsis?: string } | null {
  if (!pages) return null;
  const list = Object.values(pages).filter(
    (p) => Boolean(p.thumbnail?.source) && titlesMatchClosely(p.title ?? '', queryTitle)
  );
  if (!list.length) return null;
  const qLower = queryTitle.trim().toLowerCase();

  const sorted = [...list].sort((a, b) => {
    const aLower = (a.title ?? '').toLowerCase();
    const bLower = (b.title ?? '').toLowerCase();
    const aScore =
      (aLower.includes('film)') || aLower.includes('series)') ? 50 : 0) +
      (aLower.startsWith(qLower) ? 40 : 0);
    const bScore =
      (bLower.includes('film)') || bLower.includes('series)') ? 50 : 0) +
      (bLower.startsWith(qLower) ? 40 : 0);
    return bScore - aScore;
  });

  const best = sorted[0];
  if (!best?.thumbnail?.source) return null;
  return {
    posterUrl: best.thumbnail.source,
    synopsis: best.extract ? best.extract.slice(0, 320) : undefined,
  };
}

export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
export const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';
export const TMDB_STILL_BASE = 'https://image.tmdb.org/t/p/w500';

const TMDB_MOVIE_GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'Drama',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

const TMDB_TV_GENRE_MAP: Record<number, string> = {
  10759: 'Action',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  10762: 'Kids',
  9648: 'Mystery',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi',
  10766: 'Drama',
  10767: 'Talk',
  10768: 'Thriller',
  37: 'Western',
};

export interface TmdbSearchResult {
  id: number;
  media_type?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  popularity?: number;
  genre_ids?: number[];
  genres?: Array<{ id: number; name: string }>;
}

export interface TmdbVideoEntry {
  key?: string;
  site?: string;
  type?: string;
  official?: boolean;
}

export function buildTmdbImageUrl(
  path: string | null | undefined,
  size: 'poster' | 'backdrop' | 'still' = 'poster'
): string | undefined {
  if (!path) return undefined;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (size === 'backdrop') return `${TMDB_BACKDROP_BASE}${cleanPath}`;
  if (size === 'still') return `${TMDB_STILL_BASE}${cleanPath}`;
  return `${TMDB_POSTER_BASE}${cleanPath}`;
}

export function mapTmdbGenreIds(
  genreIds: number[] | undefined,
  kind: 'movie' | 'series'
): string[] {
  if (!genreIds || genreIds.length === 0) return ['Drama'];
  const dict = kind === 'series' ? TMDB_TV_GENRE_MAP : TMDB_MOVIE_GENRE_MAP;
  const mapped = genreIds
    .map((id) => dict[id])
    .filter((name): name is string => Boolean(name));
  const unique = Array.from(new Set(mapped));
  return unique.length > 0 ? unique.slice(0, 3) : ['Drama'];
}

export function pickBestTmdbMatch(
  results: TmdbSearchResult[],
  queryTitle: string,
  kind: 'movie' | 'series',
  targetYear?: number
): TmdbSearchResult | null {
  const candidates = results.filter((r) => Boolean(r.poster_path));
  if (candidates.length === 0) return null;

  const qLower = queryTitle.trim().toLowerCase();

  const scored = candidates
    .map((r) => {
      const candidateTitle = (
        kind === 'series'
          ? r.name || r.original_name || r.title
          : r.title || r.original_title || r.name
      )?.trim() ?? '';
      const cLower = candidateTitle.toLowerCase();
      const dateStr = kind === 'series' ? r.first_air_date : r.release_date;
      const relYear = dateStr ? Number(dateStr.slice(0, 4)) : undefined;

      let score = 0;
      if (cLower === qLower) score += 120;
      else if (titlesMatchClosely(candidateTitle, queryTitle)) score += 75;
      else if (cLower.includes(qLower) || qLower.includes(cLower)) score += 35;
      else score -= 40;

      if (targetYear && relYear) {
        const diff = Math.abs(relYear - targetYear);
        if (diff === 0) score += 45;
        else if (diff <= 1) score += 25;
        else if (diff <= 3) score += 10;
      }

      score += Math.min(20, (r.popularity ?? 0) * 0.15);
      return { r, score, candidateTitle };
    })
    .filter((entry) => entry.score > 10)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.r ?? null;
}

export function pickBestTmdbTrailerKey(
  videos: TmdbVideoEntry[] | undefined
): string | undefined {
  if (!videos || videos.length === 0) return undefined;
  const youtube = videos.filter(
    (v) => v.site === 'YouTube' && Boolean(v.key)
  );
  if (youtube.length === 0) return undefined;

  const prioritized = [...youtube].sort((a, b) => {
    const score = (v: TmdbVideoEntry) =>
      (v.type === 'Trailer' ? 40 : v.type === 'Teaser' ? 20 : 5) +
      (v.official ? 15 : 0);
    return score(b) - score(a);
  });

  return prioritized[0]?.key;
}

