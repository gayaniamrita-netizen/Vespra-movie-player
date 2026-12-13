import type WebTorrent from 'webtorrent';
import type { WebTorrentFile, WebTorrentTorrent } from 'webtorrent';
import { isAllowedRemoteMediaUrl } from './metadataResolvers';
import { unwrapStreamTargetUrl } from './magnetEngine';

export const PUBLIC_WEBRTC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.files.fm:7073/announce',
];

export type WebTorrentStatus =
  | 'initializing'
  | 'connecting'
  | 'metadata'
  | 'streaming'
  | 'done'
  | 'error';

export type WebTorrentTransportMode = 'sw-p2p' | 'blob-p2p' | 'webseed-fallback';

export interface WebTorrentFileSummary {
  index: number;
  name: string;
  path: string;
  length: number;
  isVideo: boolean;
}

export interface WebTorrentStreamStats {
  status: WebTorrentStatus;
  infoHash: string;
  torrentName: string;
  fileName: string;
  fileSizeBytes: number;
  downloadedBytes: number;
  downloadSpeedBps: number;
  uploadSpeedBps: number;
  progress: number;
  numPeers: number;
  ratio: number;
  timeRemainingMs: number;
  streamUrl?: string;
  transportMode?: WebTorrentTransportMode;
  files: WebTorrentFileSummary[];
  selectedFileIndex: number;
  message?: string;
  error?: string;
}

export interface WebTorrentSessionOptions {
  source: string | File | Uint8Array;
  expectedTitle?: string;
  expectedYear?: number;
  episode?: { season: number; episode: number };
  preferredResolution?: string;
  fallbackWebSeedUrl?: string;
  onUpdate: (stats: WebTorrentStreamStats) => void;
}

export interface WebTorrentSessionHandle {
  selectFile: (fileIndex: number) => void;
  stop: () => void;
}

let singletonClientPromise: Promise<WebTorrent> | null = null;
let swReadyPromise: Promise<boolean> | null = null;

async function getWebTorrentClient(): Promise<WebTorrent> {
  if (!singletonClientPromise) {
    singletonClientPromise = import('./processPolyfill').then(() =>
      import('webtorrent').then(({ default: WT }) => {
        const client = new WT({
          dht: false,
          lsd: false,
          utPex: false,
          // Keep automatic BEP-19 urlList disabled so third-party .torrent files
          // (like archive.org) never trigger cross-origin CORS blocks in browser fetch().
          // Safe single-file WebSeeds are attached explicitly via addWebSeed() below.
          webSeeds: false,
          maxConns: 55,
          tracker: {
            announce: PUBLIC_WEBRTC_TRACKERS,
          },
        });
        client.on('error', () => {
          // Individual torrent errors are surfaced via torrent.on('error')
        });
        return client;
      })
    );
  }
  return singletonClientPromise;
}

async function ensureServiceWorkerServer(client: WebTorrent): Promise<boolean> {
  if (client._server) return true;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }

  if (!swReadyPromise) {
    swReadyPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/wt-sw.js', {
          scope: '/',
        });

        const waitWithTimeout = Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
        ]);
        const readyReg = await waitWithTimeout;
        const activeReg = readyReg ?? reg;

        if (
          activeReg?.active &&
          (activeReg.active.state === 'activated' ||
            activeReg.active.state === 'activating')
        ) {
          if (!client._server) {
            client.createServer({ controller: activeReg });
          }
          return true;
        }
        return false;
      } catch {
        return false;
      }
    })();
  }

  return swReadyPromise;
}

const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mkv|mov|ogv)$/i;

export function isVideoFilename(name: string): boolean {
  return VIDEO_EXT_RE.test(name.trim());
}

export function pickBestTorrentFileIndex(
  files: Array<{ name: string; length: number }>,
  preferredResolution?: string
): number {
  if (files.length === 0) return -1;

  const videoIndices = files
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => isVideoFilename(f.name));

  const pool =
    videoIndices.length > 0
      ? videoIndices
      : files.map((f, idx) => ({ f, idx }));

  const nonSample = pool.filter(
    ({ f }) => !/\b(sample|trailer)\b/i.test(f.name)
  );
  const candidates = nonSample.length > 0 ? nonSample : pool;

  const res = (preferredResolution ?? '').toLowerCase();
  const resTokens = res.includes('2160') || res.includes('4k')
    ? ['2160p', '4k', 'uhd']
    : res.includes('1080')
    ? ['1080p', 'fhd']
    : res.includes('720')
    ? ['720p', 'hd']
    : res.includes('480')
    ? ['480p']
    : [];

  if (resTokens.length > 0) {
    const matchedRes = candidates
      .filter(({ f }) =>
        resTokens.some((tok) => f.name.toLowerCase().includes(tok))
      )
      .sort((a, b) => b.f.length - a.f.length);
    if (matchedRes.length > 0) {
      return matchedRes[0].idx;
    }
  }

  candidates.sort((a, b) => b.f.length - a.f.length);
  return candidates[0].idx;
}

function getSafeWebSeedUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const unwrapped = unwrapStreamTargetUrl(rawUrl);
  if (!isAllowedRemoteMediaUrl(unwrapped)) return undefined;
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/api/download/stream?url=${encodeURIComponent(
      unwrapped
    )}`;
  }
  return unwrapped;
}

export function startWebTorrentSession(
  options: WebTorrentSessionOptions
): WebTorrentSessionHandle {
  const {
    source,
    expectedTitle,
    expectedYear,
    episode,
    preferredResolution,
    fallbackWebSeedUrl,
    onUpdate,
  } = options;

  let stopped = false;
  let activeTorrent: WebTorrentTorrent | null = null;
  let pollTimer: number | null = null;
  let createdBlobUrl: string | null = null;
  let selectedIdx = -1;
  let swActive = false;
  let blobPending = false;

  const safeFallbackUrl = getSafeWebSeedUrl(fallbackWebSeedUrl);

  const emitSnapshot = (overrides: Partial<WebTorrentStreamStats> = {}) => {
    if (stopped) return;
    const t = activeTorrent;
    const files: WebTorrentFileSummary[] = (t?.files ?? []).map((f, idx) => ({
      index: idx,
      name: f.name,
      path: f.path,
      length: f.length,
      isVideo: isVideoFilename(f.name),
    }));
    const selectedFile: WebTorrentFile | undefined =
      t && selectedIdx >= 0 ? t.files[selectedIdx] : undefined;

    const totalLen = selectedFile?.length ?? t?.length ?? 0;
    const downloaded = selectedFile?.downloaded ?? t?.downloaded ?? 0;
    const progress = selectedFile?.progress ?? t?.progress ?? 0;

    onUpdate({
      status: t?.ready ? 'streaming' : 'connecting',
      infoHash: t?.infoHash ?? '',
      torrentName: t?.name ?? expectedTitle ?? 'Resolving torrent...',
      fileName: selectedFile?.name ?? '',
      fileSizeBytes: totalLen,
      downloadedBytes: downloaded,
      downloadSpeedBps: t?.downloadSpeed ?? 0,
      uploadSpeedBps: t?.uploadSpeed ?? 0,
      progress: Number.isFinite(progress) ? progress : 0,
      numPeers: t?.numPeers ?? 0,
      ratio: t?.ratio ?? 0,
      timeRemainingMs: Number.isFinite(t?.timeRemaining)
        ? t!.timeRemaining
        : 0,
      files,
      selectedFileIndex: selectedIdx,
      ...overrides,
    });
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (createdBlobUrl) {
      URL.revokeObjectURL(createdBlobUrl);
      createdBlobUrl = null;
    }
    if (activeTorrent) {
      try {
        activeTorrent.files.forEach((f) => f.deselect());
      } catch {
        // ignore
      }
      activeTorrent = null;
    }
  };

  // Source can be a magnet URI, File, Uint8Array, or proxied /api/torrents/archive-file URL
  onUpdate({
    status: 'initializing',
    infoHash: '',
    torrentName: expectedTitle ?? 'Starting WebTorrent engine...',
    fileName: '',
    fileSizeBytes: 0,
    downloadedBytes: 0,
    downloadSpeedBps: 0,
    uploadSpeedBps: 0,
    progress: 0,
    numPeers: 0,
    ratio: 0,
    timeRemainingMs: 0,
    files: [],
    selectedFileIndex: -1,
    message: 'Initializing browser WebTorrent WebRTC client...',
  });

  const activateFileStream = async (torrent: WebTorrentTorrent, idx: number) => {
    if (stopped || idx < 0 || idx >= torrent.files.length) return;
    selectedIdx = idx;
    torrent.files.forEach((f, i) => {
      if (i === idx) f.select(1);
      else f.deselect();
    });

    const chosen = torrent.files[idx];
    const hasActiveSwarmData =
      torrent.numPeers > 0 || chosen.downloaded > 0 || chosen.done;

    if (swActive && (hasActiveSwarmData || !safeFallbackUrl)) {
      try {
        const swUrl = chosen.streamURL;
        emitSnapshot({
          status: chosen.done ? 'done' : 'streaming',
          streamUrl: swUrl,
          transportMode: 'sw-p2p',
          message: `Streaming "${chosen.name}" over WebTorrent P2P`,
        });
        return;
      } catch {
        // Fallback to blob or webseed below
      }
    }

    if (safeFallbackUrl) {
      emitSnapshot({
        status: chosen.done ? 'done' : 'streaming',
        streamUrl: safeFallbackUrl,
        transportMode: 'webseed-fallback',
        message: `Streaming "${chosen.name}" via WebTorrent + same-origin proxy`,
      });
      return;
    }

    if (chosen.done && !blobPending && !createdBlobUrl) {
      blobPending = true;
      try {
        const blob = await chosen.blob();
        if (!stopped) {
          createdBlobUrl = URL.createObjectURL(blob);
          emitSnapshot({
            status: 'done',
            streamUrl: createdBlobUrl,
            transportMode: 'blob-p2p',
            message: `Ready to play "${chosen.name}" (${torrent.numPeers} peers)`,
          });
        }
      } catch {
        emitSnapshot({
          status: 'error',
          error: 'Could not prepare browser video buffer for this torrent file.',
        });
      } finally {
        blobPending = false;
      }
    } else {
      emitSnapshot({
        status: 'metadata',
        message: `Buffering "${chosen.name}" from WebRTC peers (${torrent.numPeers} connected)...`,
      });
    }
  };

  (async () => {
    try {
      const client = await getWebTorrentClient();
      if (stopped) return;

      swActive = await ensureServiceWorkerServer(client);
      if (stopped) return;

      let resolvedSource: string | File | Uint8Array = source;
      if (
        typeof source === 'string' &&
        (source.startsWith('/api/') ||
          source.startsWith('http://') ||
          source.startsWith('https://'))
      ) {
        const res = await fetch(source);
        if (!res.ok) {
          throw new Error('Could not fetch .torrent metadata file');
        }
        resolvedSource = new Uint8Array(await res.arrayBuffer());
        if (stopped) return;
      }

      // Reuse an existing torrent with matching infoHash if already loaded
      let torrent: WebTorrentTorrent | null = null;
      if (typeof resolvedSource === 'string') {
        const existing = await client.get(resolvedSource);
        if (existing && !existing.destroyed) {
          torrent = existing;
        }
      }

      if (!torrent) {
        torrent = client.add(resolvedSource, {
          announce: PUBLIC_WEBRTC_TRACKERS,
        });
      }

      activeTorrent = torrent;

      // Only attach single-file WebSeed on single-file torrents per BEP-19
      // (multi-file torrents append /<dir>/<file> to WebSeed URLs).
      if (safeFallbackUrl && torrent.ready && torrent.files.length <= 1) {
        try {
          torrent.addWebSeed(safeFallbackUrl);
        } catch {
          // ignore duplicate or unsupported webseed
        }
      }

      const handleReady = () => {
        if (stopped || !torrent) return;
        if (safeFallbackUrl && torrent.files.length <= 1) {
          try {
            torrent.addWebSeed(safeFallbackUrl);
          } catch {
            // ignore
          }
        }
        const bestIdx = pickBestTorrentFileIndex(
          torrent.files,
          preferredResolution
        );
        if (bestIdx < 0) {
          emitSnapshot({
            status: 'error',
            error: 'No playable files were found inside this torrent.',
          });
          return;
        }
        void activateFileStream(torrent, bestIdx);
      };

      torrent.on('error', (err: unknown) => {
        emitSnapshot({
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'WebTorrent failed to load this magnet or .torrent file.',
        });
      });

      if (torrent.ready) {
        handleReady();
      } else {
        emitSnapshot({
          status: 'connecting',
          message: 'Connecting to WebRTC trackers & fetching torrent metadata...',
        });
        torrent.once('ready', handleReady);
      }

      pollTimer = window.setInterval(() => {
        if (stopped || !torrent) return;
        const chosen =
          selectedIdx >= 0 ? torrent.files[selectedIdx] : undefined;

        if (chosen && chosen.done && !swActive && !safeFallbackUrl && !createdBlobUrl && !blobPending) {
          void activateFileStream(torrent, selectedIdx);
          return;
        }

        const hasSwarm =
          chosen && (torrent.numPeers > 0 || chosen.downloaded > 0 || chosen.done);

        if (chosen && swActive && (hasSwarm || !safeFallbackUrl)) {
          emitSnapshot({
            status: chosen.done ? 'done' : 'streaming',
            streamUrl: chosen.streamURL,
            transportMode: 'sw-p2p',
          });
        } else if (chosen && safeFallbackUrl) {
          emitSnapshot({
            status: chosen.done ? 'done' : 'streaming',
            streamUrl: safeFallbackUrl,
            transportMode: 'webseed-fallback',
          });
        } else {
          emitSnapshot({
            status: torrent.ready ? 'metadata' : 'connecting',
          });
        }
      }, 450);
    } catch (err) {
      emitSnapshot({
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'Unable to initialize WebTorrent client in this browser.',
      });
    }
  })();

  return {
    selectFile(fileIndex: number) {
      if (!activeTorrent || !activeTorrent.ready) return;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
        createdBlobUrl = null;
      }
      void activateFileStream(activeTorrent, fileIndex);
    },
    stop: cleanup,
  };
}

export async function seedLocalFileWithWebTorrent(
  file: File
): Promise<{ infoHash: string; magnetUri: string }> {
  const client = await getWebTorrentClient();
  return new Promise((resolve, reject) => {
    try {
      const torrent = client.seed(
        file,
        { announce: PUBLIC_WEBRTC_TRACKERS },
        (seeded) => {
          resolve({
            infoHash: seeded.infoHash,
            magnetUri: seeded.magnetURI,
          });
        }
      );
      torrent.once('error', (err: unknown) => {
        reject(
          err instanceof Error ? err : new Error('Could not seed file via WebTorrent')
        );
      });
    } catch (err) {
      reject(
        err instanceof Error ? err : new Error('Could not seed file via WebTorrent')
      );
    }
  });
}
