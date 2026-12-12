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
