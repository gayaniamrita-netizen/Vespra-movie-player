import {
  EpisodeItem,
  MediaItem,
  StreamSource,
} from './libraryEngine';

export interface ParsedMagnetUri {
  infoHash: string;
  displayName: string;
  trackers: string[];
  webSeeds: string[];
  exactLength?: number;
  rawUri: string;
}

export function parseMagnetUri(rawUri: string): ParsedMagnetUri | null {
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('magnet:?')) return null;

  const queryPart = trimmed.slice('magnet:?'.length);
  const params = new URLSearchParams(queryPart);

  const xtValues = params.getAll('xt');
  let infoHash = '';
  for (const xt of xtValues) {
    const match = xt.match(/^urn:btih:([a-zA-Z0-9]{32,40})$/i);
    if (match) {
      infoHash = match[1].toLowerCase();
      break;
    }
  }
  if (!infoHash) return null;

  const displayName = (params.get('dn') || `Magnet ${infoHash.slice(0, 8)}`).trim();
  const trackers = params.getAll('tr').filter(Boolean);
  const webSeeds = [
    ...params.getAll('ws'),
    ...params.getAll('as'),
  ].filter(Boolean);

  const xlRaw = Number(params.get('xl'));
  const exactLength =
    Number.isFinite(xlRaw) && xlRaw > 0 ? Math.trunc(xlRaw) : undefined;

  return {
    infoHash,
    displayName,
    trackers,
    webSeeds,
    exactLength,
    rawUri: trimmed,
  };
}

export function unwrapStreamTargetUrl(candidateUrl: string): string {
  try {
    const parsed = new URL(candidateUrl, 'https://vespera.local');
    if (parsed.pathname === '/api/download/stream') {
      const inner = parsed.searchParams.get('url');
      if (inner) return inner;
    }
  } catch {
    // Ignore parse errors and return original
  }
  return candidateUrl;
}

export function formatShortHash(infoHash: string): string {
  if (!infoHash) return '';
  if (infoHash.length <= 12) return infoHash;
  return `${infoHash.slice(0, 6)}…${infoHash.slice(-4)}`;
}

export function buildReleaseTorrentFilename(
  title: string,
  year: number,
  resolutionLabel: string,
  episode?: Pick<EpisodeItem, 'season' | 'episode'>
): string {
  const baseTitle = title
    .replace(/[^\w\s.-]+/g, '')
    .trim()
    .replace(/\s+/g, '.');
  const epToken = episode
    ? `.S${String(episode.season).padStart(2, '0')}E${String(
        episode.episode
      ).padStart(2, '0')}`
    : `.${year || 2026}`;
  const resToken = resolutionLabel
    .replace(/\s+/g, '.')
    .replace(/[^a-zA-Z0-9.]/g, '');
  return `${baseTitle || 'Vespera.Title'}${epToken}.${resToken || '1080p'}.Dolby.Atmos.mp4`;
}

export interface ResolvedGeneratedMagnet {
  infoHash: string;
  magnetUri: string;
  filename: string;
  downloadUrl: string;
  streamUrl?: string;
  resolutionLabel: string;
  lengthBytes: number;
}

export async function generateMagnetForStream(options: {
  media: Pick<MediaItem, 'title' | 'year'>;
  episode?: Pick<EpisodeItem, 'season' | 'episode'>;
  stream?: StreamSource;
  resolutionLabel?: string;
}): Promise<ResolvedGeneratedMagnet> {
  const { media, episode, stream, resolutionLabel } = options;
  const resolvedResLabel = stream?.label || resolutionLabel || '1080p Full HD';
  const targetName = buildReleaseTorrentFilename(
    media.title,
    media.year,
    resolvedResLabel,
    episode
  );
  const lengthBytes =
    stream?.sizeBytes ??
    (resolvedResLabel.includes('2160')
      ? 2_147_483_648
      : resolvedResLabel.includes('720')
      ? 734_003_200
      : 1_288_490_188);

  const res = await fetch('/api/torrents/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: targetName,
      lengthBytes,
      streamUrl: stream?.url,
      format: 'json',
    }),
  });

  if (!res.ok) {
    throw new Error('Could not generate magnet torrent link');
  }

  const data = (await res.json()) as {
    infoHash: string;
    magnetUri: string;
    filename: string;
    downloadUrl: string;
  };

  return {
    infoHash: data.infoHash,
    magnetUri: data.magnetUri,
    filename: data.filename,
    downloadUrl: data.downloadUrl,
    streamUrl: stream?.url,
    resolutionLabel: resolvedResLabel,
    lengthBytes,
  };
}

export interface CustomMagnetResolutionResult {
  valid: boolean;
  mode: 'webseed' | 'archive-match' | 'p2p-only';
  infoHash: string;
  displayName: string;
  trackers: string[];
  streamUrl?: string;
  streamSources?: StreamSource[];
  message?: string;
}

export async function resolveCustomMagnetUri(
  magnetUri: string,
  expected?: {
    title: string;
    year?: number;
    episode?: Pick<EpisodeItem, 'season' | 'episode'>;
  }
): Promise<CustomMagnetResolutionResult> {
  const res = await fetch('/api/torrents/magnet-resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      magnetUri,
      expectedTitle: expected?.title,
      expectedYear: expected?.year,
      season: expected?.episode?.season,
      episode: expected?.episode?.episode,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Invalid magnet URI');
  }
  return (await res.json()) as CustomMagnetResolutionResult;
}

export interface ExactTitleMatchResponse {
  exactMatchFound: boolean;
  matchedTitle?: string;
  archiveIdentifier?: string;
  streamSources: StreamSource[];
  torrentInfo?: {
    torrentUrl?: string;
    filename: string;
    sizeBytes?: number;
    sourceName: string;
  };
  trailerKey?: string;
  sourceNote: string;
}

export async function checkExactTitleMatchStream(params: {
  title: string;
  kind: 'movie' | 'series';
  year?: number;
  isUpcoming?: boolean;
  episode?: Pick<EpisodeItem, 'season' | 'episode'>;
}): Promise<ExactTitleMatchResponse> {
  const sp = new URLSearchParams({
    title: params.title,
    kind: params.kind,
  });
  if (params.year) sp.set('year', String(params.year));
  if (params.isUpcoming) sp.set('isUpcoming', '1');
  if (params.episode) {
    sp.set('season', String(params.episode.season));
    sp.set('episode', String(params.episode.episode));
  }
  const res = await fetch(`/api/torrents/exact-match?${sp.toString()}`);
  if (!res.ok) {
    return {
      exactMatchFound: false,
      streamSources: [],
      sourceNote: 'Exact stream lookup unavailable.',
    };
  }
  return (await res.json()) as ExactTitleMatchResponse;
}
