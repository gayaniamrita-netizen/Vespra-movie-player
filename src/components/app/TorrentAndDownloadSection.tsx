import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileDown,
  Magnet,
  Search,
  X,
  Zap,
} from 'lucide-react';
import {
  FastDownloadProgress,
  runFastMultiStreamDownload,
} from '../../utils/fastDownloader';
import {
  formatBytesHuman,
  getEffectiveStreamSources,
  MediaItem,
  StreamSource,
  TorrentInfo,
} from '../../utils/libraryEngine';

interface TorrentAndDownloadSectionProps {
  media: MediaItem;
  onPlayResolution?: (media: MediaItem, resolutionLabel: string) => void;
  onAttachMetadata?: (
    mediaId: string,
    patch: {
      posterUrl?: string;
      streamSources?: StreamSource[];
      torrentInfo?: TorrentInfo;
      archiveIdentifier?: string;
    }
  ) => void;
}

export function TorrentAndDownloadSection({
  media,
  onPlayResolution,
  onAttachMetadata,
}: TorrentAndDownloadSectionProps) {
  const streams = getEffectiveStreamSources(media);
  const [selectedStreamIdx, setSelectedStreamIdx] = useState(0);
  const [threads, setThreads] = useState<number>(6);
  const [dlProgress, setDlProgress] = useState<FastDownloadProgress | null>(null);
  const [searchingTorrent, setSearchingTorrent] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [generatedMagnet, setGeneratedMagnet] = useState<string | null>(
    media.torrentInfo?.magnetUri ?? null
  );
  const [copiedMagnet, setCopiedMagnet] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const selectedStream = streams[selectedStreamIdx];

  const handleFindOnlineSources = async () => {
    setSearchingTorrent(true);
    setSearchMessage(null);
    try {
      const sp = new URLSearchParams({
        title: media.title,
        kind: media.kind,
        year: String(media.year),
      });
      const res = await fetch(`/api/torrents/exact-match?${sp.toString()}`);
      if (!res.ok) throw new Error('Lookup failed');
      const data = (await res.json()) as {
        exactMatchFound: boolean;
        matchedTitle?: string;
        archiveIdentifier?: string;
        streamSources?: StreamSource[];
        torrentInfo?: TorrentInfo;
        sourceNote?: string;
      };
      if (!data.exactMatchFound || !data.streamSources?.length) {
        setSearchMessage(
          data.sourceNote ||
            `No open-access stream found automatically for "${media.title}". Paste a magnet link or load a .torrent file in WebTorrent.`
        );
      } else {
        onAttachMetadata?.(media.id, {
          streamSources: data.streamSources,
          torrentInfo: data.torrentInfo ?? media.torrentInfo,
          archiveIdentifier: data.archiveIdentifier,
        });
        setSearchMessage(
          `Found "${data.matchedTitle || media.title}": ${
            data.streamSources.length
          } stream resolution(s) ready.`
        );
      }
    } catch {
      setSearchMessage('Could not reach open-access torrent index right now.');
    } finally {
      setSearchingTorrent(false);
    }
  };

  const handleGenerateWebSeedTorrent = async () => {
    const targetName =
      media.filename ||
      `${media.title.replace(/\s+/g, '.')}.${media.year}.${
        selectedStream?.label.split(' ')[0] || '1080p'
      }.mp4`;
    const lengthBytes = selectedStream?.sizeBytes ?? 282_690_045;

    const res = await fetch('/api/torrents/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: targetName,
        lengthBytes,
        streamUrl: selectedStream?.url,
        format: 'json',
      }),
    });

    if (!res.ok) return;
    const data = (await res.json()) as {
      magnetUri: string;
      downloadUrl: string;
      infoHash: string;
      filename: string;
    };
    setGeneratedMagnet(data.magnetUri);

    const a = document.createElement('a');
    a.href = data.downloadUrl;
    a.download = data.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCopyMagnet = async () => {
    if (!generatedMagnet) return;
    await navigator.clipboard?.writeText(generatedMagnet).catch(() => {});
    setCopiedMagnet(true);
    window.setTimeout(() => setCopiedMagnet(false), 1800);
  };

  const handleStartFastDownload = async () => {
    if (!selectedStream) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const ext = selectedStream.format.toLowerCase().includes('webm') ? 'webm' : 'mp4';
    const cleanFile = `${media.title.replace(/[^\w.-]+/g, '_')}_${selectedStream.label.replace(
      /\s+/g,
      '_'
    )}.${ext}`;

    try {
      await runFastMultiStreamDownload({
        sourceUrl: selectedStream.url,
        filename: cleanFile,
        threads,
        signal: controller.signal,
        onProgress: setDlProgress,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setDlProgress((prev) =>
          prev
            ? { ...prev, status: 'cancelled' }
            : {
                status: 'cancelled',
                downloadedBytes: 0,
                totalBytes: 0,
                speedBytesPerSec: 0,
                threads,
                chunkProgress: [],
              }
        );
      } else {
        setDlProgress({
          status: 'error',
          downloadedBytes: 0,
          totalBytes: 0,
          speedBytesPerSec: 0,
          threads,
          chunkProgress: [],
          errorMessage: (err as Error).message || 'Download failed',
        });
      }
    }
  };

  const archiveTorrentHref = media.torrentInfo?.torrentUrl
    ? `/api/torrents/archive-file?url=${encodeURIComponent(
        media.torrentInfo.torrentUrl
      )}&filename=${encodeURIComponent(media.torrentInfo.filename)}`
    : undefined;

  const pct =
    dlProgress && dlProgress.totalBytes > 0
      ? Math.min(
          100,
          Math.round((dlProgress.downloadedBytes / dlProgress.totalBytes) * 100)
        )
      : 0;

  return (
    <div className="border-t border-white/10 pt-5 space-y-5">
      {/* Multi-Resolution Online Play & Fast Download */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#B9B2CE]">
            Online resolutions & accelerated direct download
          </h3>
          {streams.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-[#B9B2CE]">
              <span>Threads:</span>
              {[4, 6, 8].map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={threads === t}
                  onClick={() => setThreads(t)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums border ${
                    threads === t
                      ? 'bg-[#FFD592] text-[#0E0C16] border-[#FFD592]'
                      : 'border-white/10 bg-white/5 text-[#B9B2CE] hover:text-white'
                  }`}
                >
                  {t}x
                </button>
              ))}
            </div>
          )}
        </div>

        {streams.length > 0 ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {streams.map((src, idx) => {
                const active = selectedStreamIdx === idx;
                return (
                  <button
                    key={src.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedStreamIdx(idx)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#FFD592] bg-[#FFD592]/12 text-[#F3EFF8]'
                        : 'border-white/10 bg-[#0E0C16]/60 text-[#B9B2CE] hover:border-white/25'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F3EFF8]">
                      {src.label}
                    </div>
                    <div className="text-[11px] text-[#B9B2CE] tabular-nums">
                      {formatBytesHuman(src.sizeBytes)}
                      {src.bitrateMbps ? ` · ${src.bitrateMbps} Mbps` : ''}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedStream && (
              <div className="flex flex-wrap items-center gap-2.5">
                {onPlayResolution && (
                  <button
                    type="button"
                    onClick={() => onPlayResolution(media, selectedStream.label)}
                    className="px-4 py-2 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FFD592] transition-colors whitespace-nowrap"
                  >
                    <Magnet className="w-3.5 h-3.5" />
                    Stream / Magnet ({selectedStream.label.split(' ')[0]})
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleStartFastDownload}
                  disabled={
                    dlProgress?.status === 'downloading' ||
                    dlProgress?.status === 'probing'
                  }
                  className="px-4 py-2 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Download via Magnet ({threads}x)
                </button>

                <a
                  href={`/api/download/stream?url=${encodeURIComponent(
                    selectedStream.url
                  )}&filename=${encodeURIComponent(
                    `${media.title.replace(/[^\w.-]+/g, '_')}_${selectedStream.label.replace(
                      /\s+/g,
                      '_'
                    )}.mp4`
                  )}&download=1`}
                  className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-[#B9B2CE] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Direct file link
                </a>
              </div>
            )}

            {dlProgress && (
              <div className="rounded-xl border border-white/10 bg-[#0E0C16]/80 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[#F3EFF8]">
                    {dlProgress.status === 'probing' && 'Probing multi-range server...'}
                    {dlProgress.status === 'downloading' &&
                      `Downloading across ${dlProgress.threads} parallel streams · ${formatBytesHuman(
                        dlProgress.speedBytesPerSec
                      )}/s`}
                    {dlProgress.status === 'assembling' && 'Assembling verified file...'}
                    {dlProgress.status === 'done' && 'Download complete'}
                    {dlProgress.status === 'cancelled' && 'Download cancelled'}
                    {dlProgress.status === 'error' &&
                      (dlProgress.errorMessage || 'Download error')}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[#FFD592]">
                      {pct}% ({formatBytesHuman(dlProgress.downloadedBytes)} /{' '}
                      {formatBytesHuman(dlProgress.totalBytes)})
                    </span>
                    {(dlProgress.status === 'downloading' ||
                      dlProgress.status === 'probing') && (
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        aria-label="Cancel download"
                        className="text-[#B9B2CE] hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{ width: `${pct}%`, background: 'var(--iris)' }}
                  />
                </div>
                {dlProgress.chunkProgress.length > 1 && (
                  <div className="grid grid-cols-6 sm:grid-cols-8 gap-1 pt-0.5">
                    {dlProgress.chunkProgress.map((cp, i) => (
                      <div
                        key={i}
                        title={`Stream ${i + 1}: ${cp}%`}
                        className="h-1 rounded bg-white/10 overflow-hidden"
                      >
                        <div
                          className="h-full bg-[#FFD592]"
                          style={{ width: `${cp}%` }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#0E0C16]/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#B9B2CE]">
              No remote stream attached to this title yet. Search open archives for playable resolutions & torrents.
            </span>
            <button
              type="button"
              disabled={searchingTorrent}
              onClick={handleFindOnlineSources}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] hover:bg-white/10 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-[#FFD592]" />
              {searchingTorrent ? 'Searching...' : 'Find online stream & .torrent'}
            </button>
          </div>
        )}
      </div>

      {/* Torrent File Finder & Direct .torrent Download */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#B9B2CE]">
            Torrent file & magnet link
          </h3>
          {media.torrentInfo && (
            <span className="text-[11px] text-[#B9B2CE]/80 tabular-nums">
              {media.torrentInfo.sourceName} · {formatBytesHuman(media.torrentInfo.sizeBytes)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {archiveTorrentHref && (
            <a
              href={archiveTorrentHref}
              download={media.torrentInfo?.filename}
              className="px-4 py-2 rounded-lg bg-[#FFD592] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white transition-colors whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Download .torrent ({media.torrentInfo?.filename})
            </a>
          )}

          <button
            type="button"
            onClick={handleGenerateWebSeedTorrent}
            className="px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 text-[#FF9A5C]" />
            Generate WebSeed .torrent
          </button>

          {!archiveTorrentHref && (
            <button
              type="button"
              disabled={searchingTorrent}
              onClick={handleFindOnlineSources}
              className="px-3.5 py-2 rounded-lg border border-white/10 text-[#B9B2CE] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              {searchingTorrent ? 'Searching...' : 'Find archive .torrent'}
            </button>
          )}

          {generatedMagnet && (
            <button
              type="button"
              onClick={handleCopyMagnet}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-[#FFD592] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-white/10 whitespace-nowrap"
            >
              {copiedMagnet ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Magnet className="w-3.5 h-3.5" />
              )}
              {copiedMagnet ? 'Copied magnet' : 'Copy magnet'}
              <Copy className="w-3 h-3 opacity-70" />
            </button>
          )}
        </div>

        {searchMessage && (
          <p className="text-xs text-[#FFD592]">{searchMessage}</p>
        )}
      </div>
    </div>
  );
}
