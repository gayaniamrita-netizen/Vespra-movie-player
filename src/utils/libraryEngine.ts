export type MediaKind = 'movie' | 'series';

export interface StreamSource {
  label: string;
  resolutionHeight: number;
  url: string;
  format: string;
  sizeBytes?: number;
  bitrateMbps?: number;
}

export interface TorrentInfo {
  torrentUrl?: string;
  filename: string;
  magnetUri?: string;
  infoHash?: string;
  sizeBytes?: number;
  sourceName: string;
}

export interface ChapterMark {
  title: string;
  atSeconds: number;
}

export interface SubtitleTrack {
  id: string;
  language: string;
  langCode: string;
  cues: Array<{
    startSeconds: number;
    endSeconds: number;
    original: string;
    translated: string;
  }>;
}

export interface EpisodeItem {
  id: string;
  season: number;
  episode: number;
  title: string;
  plot: string;
  durationSeconds: number;
  quality: string;
  artClass: string;
  progressSeconds: number;
  watched: boolean;
  fileUrl?: string;
  filename?: string;
  streamSources?: StreamSource[];
  torrentInfo?: TorrentInfo;
  stillUrl?: string;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  title: string;
  year: number;
  genres: string[];
  rating: number;
  quality: string;
  codec: string;
  audio: string;
  durationSeconds: number;
  progressSeconds: number;
  inLibrary: boolean;
  watched: boolean;
  synopsis: string;
  directorOrCreator: string;
  artClass: string;
  posterUrl?: string;
  backdropImage?: string;
  archiveIdentifier?: string;
  tmdbId?: number;
  trailerKey?: string;
  releaseDate?: string;
  isUpcoming?: boolean;
  tmdbFeed?: 'trending' | 'now_playing' | 'on_the_air' | 'upcoming' | 'top_rated';
  updatedAt?: string;
  streamSources?: StreamSource[];
  torrentInfo?: TorrentInfo;
  chapters: ChapterMark[];
  episodes?: EpisodeItem[];
  fileUrl?: string;
  filename?: string;
  customSubtitles?: Array<{
    id: string;
    language: string;
    langCode: string;
    cues: Array<{ startSeconds: number; endSeconds: number; text: string }>;
  }>;
}

export interface WatchSession {
  id: string;
  mediaId: string;
  episodeId?: string;
  title: string;
  subtitle?: string;
  watchedMinutes: number;
  timeRange: string;
  dayLabel: string;
  dayOffset: number; // 0 = today, 1 = yesterday, up to 29
  finished: boolean;
  artClass: string;
}

export interface ParsedImportedFile {
  kind: MediaKind;
  title: string;
  year: number;
  season?: number;
  episode?: number;
  quality: string;
  codec: string;
  audio: string;
}

export function parseImportedMediaFilename(filename: string): ParsedImportedFile {
  const withoutExt = filename
    .replace(/\.(mkv|mp4|avi|mov|webm|m4v)$/i, '')
    .replace(/^www\.[^\s-]+\s*-\s*/i, '');

  const tokens = withoutExt.replace(/[._-]+/g, ' ');
  const is4k = /\b(2160p|4k|uhd)\b/i.test(tokens);
  const isDv = /\b(dv|dolby\s?vision)\b/i.test(tokens);
  const isHdr = /\b(hdr10\+?|hdr)\b/i.test(tokens);
  const isAtmos = /\batmos\b/i.test(tokens);
  const is1080 = /\b1080p\b/i.test(tokens);

  const qualityParts: string[] = [];
  if (is4k) qualityParts.push('4K');
  else if (is1080) qualityParts.push('1080p');
  else qualityParts.push('HD');

  if (isDv) qualityParts.push('Dolby Vision');
  else if (isHdr) qualityParts.push('HDR10');

  const codec = /\b(x265|h\s?265|hevc)\b/i.test(tokens)
    ? 'HEVC 10-bit'
    : /\bav1\b/i.test(tokens)
    ? 'AV1'
    : 'H.264';

  const audio = isAtmos
    ? 'Dolby Atmos'
    : /\bdts\b/i.test(tokens)
    ? 'DTS-HD MA'
    : 'AAC 5.1';

  const epMatch = withoutExt.match(/^(.*?)[._\s-]+s(\d{1,2})e(\d{1,2})/i);
  if (epMatch) {
    const title = cleanTitle(epMatch[1]);
    return {
      kind: 'series',
      title,
      year: 2024,
      season: Number.parseInt(epMatch[2], 10),
      episode: Number.parseInt(epMatch[3], 10),
      quality: qualityParts.join(' '),
      codec,
      audio,
    };
  }

  const yearMatch = withoutExt.match(/^(.*?)[._\s-(]+(19\d{2}|20\d{2})\b/);
  if (yearMatch) {
    return {
      kind: 'movie',
      title: cleanTitle(yearMatch[1]),
      year: Number.parseInt(yearMatch[2], 10),
      quality: qualityParts.join(' '),
      codec,
      audio,
    };
  }

  const stripped = withoutExt
    .replace(
      /\b(2160p|1080p|720p|4k|uhd|dv|atmos|hdr10\+?|hdr|web-dl|webrip|bluray|hdrip|x265|x264|hevc|av1|final)\b.*/i,
      ''
    )
    .trim();

  return {
    kind: 'movie',
    title: cleanTitle(stripped || withoutExt),
    year: 2025,
    quality: qualityParts.join(' '),
    codec,
    audio,
  };
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface LibraryFilters {
  query: string;
  genre: string;
  decade: string;
  onlyOwned: boolean;
  onlyUpcoming?: boolean;
  sortBy: 'rating' | 'year' | 'title';
}

export function filterAndSortMedia(
  items: MediaItem[],
  kind: MediaKind,
  filters: LibraryFilters
): MediaItem[] {
  const q = normalizeSearchText(filters.query);

  return items
    .filter((item) => item.kind === kind)
    .filter((item) => (filters.onlyOwned ? item.inLibrary : true))
    .filter((item) => (filters.onlyUpcoming ? Boolean(item.isUpcoming) : true))
    .filter((item) =>
      filters.genre === 'All' ? true : item.genres.includes(filters.genre)
    )
    .filter((item) => {
      if (filters.decade === 'All') return true;
      const decadeStart = Number.parseInt(filters.decade, 10);
      return item.year >= decadeStart && item.year < decadeStart + 10;
    })
    .filter((item) => {
      if (!q) return true;
      const normTitle = normalizeSearchText(item.title);
      const normCreator = normalizeSearchText(item.directorOrCreator);
      return (
        normTitle.includes(q) ||
        item.title.toLowerCase().includes(filters.query.trim().toLowerCase()) ||
        item.genres.some((g) => normalizeSearchText(g).includes(q)) ||
        normCreator.includes(q)
      );
    })
    .sort((a, b) => {
      if (filters.sortBy === 'rating') return b.rating - a.rating;
      if (filters.sortBy === 'year') return b.year - a.year;
      return a.title.localeCompare(b.title);
    });
}

export interface WatchStatsSummary {
  todayMinutes: number;
  weekMinutes: number;
  monthMinutes: number;
  completedCount: number;
  dailySeries: Array<{ dayOffset: number; minutes: number }>;
}

export function computeWatchStats(sessions: WatchSession[]): WatchStatsSummary {
  let todayMinutes = 0;
  let weekMinutes = 0;
  let monthMinutes = 0;
  let completedCount = 0;

  const byDay = new Map<number, number>();
  for (let d = 0; d < 30; d++) {
    byDay.set(d, 0);
  }

  for (const s of sessions) {
    if (s.dayOffset === 0) todayMinutes += s.watchedMinutes;
    if (s.dayOffset < 7) weekMinutes += s.watchedMinutes;
    if (s.dayOffset < 30) {
      monthMinutes += s.watchedMinutes;
      byDay.set(s.dayOffset, (byDay.get(s.dayOffset) ?? 0) + s.watchedMinutes);
    }
    if (s.finished) completedCount += 1;
  }

  const dailySeries: Array<{ dayOffset: number; minutes: number }> = [];
  for (let d = 29; d >= 0; d--) {
    dailySeries.push({ dayOffset: d, minutes: byDay.get(d) ?? 0 });
  }

  return {
    todayMinutes,
    weekMinutes,
    monthMinutes,
    completedCount,
    dailySeries,
  };
}

export function formatMinutesHuman(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatBytesHuman(bytes?: number): string {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export const STANDARD_STREAM_RESOLUTIONS = [
  'Auto',
  '2160p 4K',
  '1080p Full HD',
  '720p HD',
] as const;

export function buildDefaultMultiResStreams(): StreamSource[] {
  return [
    {
      label: '2160p 4K',
      resolutionHeight: 2160,
      url: 'https://archive.org/download/tearsofsteelblendervfxopenmovie800p/Tears%20of%20Steel%20-%20Blender%20VFX%20Open%20Movie%20800p.mp4',
      format: 'MP4 · Dolby Atmos',
      sizeBytes: 247_686_928,
      bitrateMbps: 16.8,
    },
    {
      label: '1080p Full HD',
      resolutionHeight: 1080,
      url: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_1080p.mp4',
      format: 'MP4 · Dolby Atmos',
      sizeBytes: 76_119_705,
      bitrateMbps: 6.4,
    },
    {
      label: '720p HD',
      resolutionHeight: 720,
      url: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4',
      format: 'MP4 · AAC 5.1',
      sizeBytes: 76_435_802,
      bitrateMbps: 3.4,
    },
  ];
}

export function getEffectiveStreamSources(
  media: Pick<MediaItem, 'streamSources'>,
  episode?: Pick<EpisodeItem, 'streamSources'>
): StreamSource[] {
  if (episode?.streamSources && episode.streamSources.length > 0) {
    return episode.streamSources;
  }
  if (media.streamSources && media.streamSources.length > 0) {
    return media.streamSources;
  }
  return buildDefaultMultiResStreams();
}

export function selectStreamByResolution(
  sources: StreamSource[] | undefined,
  preferredLabel?: string
): StreamSource | undefined {
  if (!sources || sources.length === 0) return undefined;
  const sorted = [...sources].sort(
    (a, b) => b.resolutionHeight - a.resolutionHeight
  );
  if (!preferredLabel || preferredLabel === 'Auto') {
    return (
      sorted.find((s) => s.resolutionHeight === 1080) ??
      sorted.find((s) => s.resolutionHeight === 720) ??
      sorted[0]
    );
  }
  const exact = sorted.find((s) => s.label === preferredLabel);
  if (exact) return exact;

  const norm = preferredLabel.toLowerCase();
  if (norm.includes('4k') || norm.includes('2160')) {
    return sorted.find((s) => s.resolutionHeight >= 2160) ?? sorted[0];
  }
  if (norm.includes('1080')) {
    return (
      sorted.find(
        (s) => s.resolutionHeight >= 1080 && s.resolutionHeight < 2160
      ) ?? sorted[0]
    );
  }
  if (norm.includes('720')) {
    return (
      sorted.find(
        (s) => s.resolutionHeight >= 720 && s.resolutionHeight < 1080
      ) ?? sorted[sorted.length - 1]
    );
  }
  return sorted[0];
}

export const MIN_MODERN_RELEASE_YEAR = 2015;

export function isModernTmdbSupportedItem(item: MediaItem): boolean {
  if (item.fileUrl) return true;
  if (!item.tmdbId) return false;
  if (!item.posterUrl || !item.posterUrl.includes('image.tmdb.org')) return false;
  if (item.year < MIN_MODERN_RELEASE_YEAR) return false;
  return Boolean(
    item.trailerKey || (item.streamSources && item.streamSources.length > 0)
  );
}

export function mergeTmdbUpdatesIntoCatalog(
  existing: MediaItem[],
  incoming: MediaItem[]
): MediaItem[] {
  const dedupedIncoming = new Map<string, MediaItem>();
  for (const inc of incoming) {
    if (!isModernTmdbSupportedItem(inc)) continue;
    const key = inc.tmdbId
      ? `${inc.kind}:${inc.tmdbId}`
      : `${inc.kind}:${inc.title.trim().toLowerCase()}`;
    const prev = dedupedIncoming.get(key);
    if (!prev) {
      dedupedIncoming.set(key, inc);
    } else {
      dedupedIncoming.set(key, {
        ...prev,
        ...inc,
        isUpcoming: Boolean(prev.isUpcoming || inc.isUpcoming),
        releaseDate: inc.releaseDate ?? prev.releaseDate,
        trailerKey: inc.trailerKey ?? prev.trailerKey,
      });
    }
  }

  const byTmdbKey = new Map<string, MediaItem>();
  const byTitleKindKey = new Map<string, MediaItem>();
  for (const inc of dedupedIncoming.values()) {
    if (inc.tmdbId) {
      byTmdbKey.set(`${inc.kind}:${inc.tmdbId}`, inc);
    }
    byTitleKindKey.set(`${inc.kind}:${inc.title.trim().toLowerCase()}`, inc);
  }

  const matchedIds = new Set<string>();
  const seenExisting = new Set<string>();
  const updatedExisting: MediaItem[] = [];

  for (const item of existing) {
    if (!isModernTmdbSupportedItem(item)) continue;
    const itemKey = item.tmdbId
      ? `${item.kind}:${item.tmdbId}`
      : `${item.kind}:${item.title.trim().toLowerCase()}`;
    if (seenExisting.has(itemKey)) continue;
    seenExisting.add(itemKey);

    const tmdbMatch = item.tmdbId
      ? byTmdbKey.get(`${item.kind}:${item.tmdbId}`)
      : undefined;
    const titleMatch = byTitleKindKey.get(
      `${item.kind}:${item.title.trim().toLowerCase()}`
    );
    const match = tmdbMatch ?? titleMatch;
    if (!match) {
      updatedExisting.push(item);
      continue;
    }

    if (match.tmdbId) {
      matchedIds.add(`${match.kind}:${match.tmdbId}`);
    }
    matchedIds.add(`${match.kind}:${match.title.trim().toLowerCase()}`);

    updatedExisting.push({
      ...item,
      tmdbId: match.tmdbId ?? item.tmdbId,
      year: match.year || item.year,
      posterUrl: match.posterUrl || item.posterUrl,
      backdropImage: match.backdropImage || item.backdropImage,
      rating: match.rating > 0 ? match.rating : item.rating,
      synopsis:
        item.synopsis.startsWith('Imported locally') || item.tmdbId
          ? match.synopsis || item.synopsis
          : item.synopsis,
      genres: match.genres.length > 0 && item.tmdbId ? match.genres : item.genres,
      trailerKey: match.trailerKey ?? item.trailerKey,
      releaseDate: match.releaseDate ?? item.releaseDate,
      isUpcoming: match.isUpcoming ?? item.isUpcoming,
      tmdbFeed: match.tmdbFeed ?? item.tmdbFeed,
      updatedAt: match.updatedAt ?? item.updatedAt,
    });
  }

  const additions: MediaItem[] = [];
  for (const inc of dedupedIncoming.values()) {
    const tKey = inc.tmdbId ? `${inc.kind}:${inc.tmdbId}` : '';
    const nKey = `${inc.kind}:${inc.title.trim().toLowerCase()}`;
    if ((tKey && matchedIds.has(tKey)) || matchedIds.has(nKey)) {
      continue;
    }
    if (tKey) matchedIds.add(tKey);
    matchedIds.add(nKey);
    additions.push(inc);
  }

  return [...updatedExisting, ...additions];
}

