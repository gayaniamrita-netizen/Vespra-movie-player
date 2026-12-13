import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileDown,
  Film,
  Loader2,
  Magnet,
  Play,
  X,
  Zap,
} from 'lucide-react';
import {
  FastDownloadProgress,
  runFastMultiStreamDownload,
} from '../../utils/fastDownloader';
import {
  EpisodeItem,
  formatBytesHuman,
  getEffectiveStreamSources,
  MediaItem,
  selectStreamByResolution,
  STANDARD_STREAM_RESOLUTIONS,
} from '../../utils/libraryEngine';
import {
  buildReleaseTorrentFilename,
  CustomMagnetResolutionResult,
  formatShortHash,
  generateMagnetForStream,
  ResolvedGeneratedMagnet,
  resolveCustomMagnetUri,
} from '../../utils/magnetEngine';
import type { ActivePlaybackTarget } from './VideoPlayerModal';

export interface StreamLaunchRequest {
  media: MediaItem;
  episode?: EpisodeItem;
  startAtSeconds?: number;
  preferredResolution?: string;
}

interface StreamMagnetModalProps {
  request: StreamLaunchRequest;
  onStartPlayback: (target: ActivePlaybackTarget) => void;
  onClose: () => void;
}

export function StreamMagnetModal({
  request,
  onStartPlayback,
  onClose,
}: StreamMagnetModalProps) {
  const { media, episode, startAtSeconds } = request;
  const streamSources = useMemo(
    () => getEffectiveStreamSources(media, episode),
    [episode, media]
  );

  const [selectedResolution, setSelectedResolution] = useState<string>(
    request.preferredResolution || 'Auto'
  );
  const [generatedMagnet, setGeneratedMagnet] =
    useState<ResolvedGeneratedMagnet | null>(null);
  const [generatingMagnet, setGeneratingMagnet] = useState(false);
  const [magnetError, setMagnetError] = useState<string | null>(null);
  const [copiedMagnet, setCopiedMagnet] = useState(false);

  const [dlProgress, setDlProgress] = useState<FastDownloadProgress | null>(
    null
  );
  const abortRef = useRef<AbortController | null>(null);

  const [customExpanded, setCustomExpanded] = useState(false);
  const [customUri, setCustomUri] = useState('');
  const [resolvingCustom, setResolvingCustom] = useState(false);
  const [customResult, setCustomResult] =
    useState<CustomMagnetResolutionResult | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const activeStream = useMemo(
    () =>
      selectStreamByResolution(streamSources, selectedResolution) ??
      streamSources[0],
    [selectedResolution, streamSources]
  );

  const autoResolvedStream = useMemo(
    () => selectStreamByResolution(streamSources, 'Auto') ?? streamSources[0],
    [streamSources]
  );

  useEffect(() => {
    setSelectedResolution(request.preferredResolution || 'Auto');
    setCustomResult(null);
    setCustomError(null);
  }, [media.id, episode?.id, request.preferredResolution]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!activeStream) return;
    let cancelled = false;
    setGeneratingMagnet(true);
    setMagnetError(null);

    generateMagnetForStream({
      media,
      episode,
      stream: activeStream,
    })
      .then((resolved) => {
        if (!cancelled) {
          setGeneratedMagnet(resolved);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMagnetError(
            err instanceof Error
              ? err.message
              : 'Could not generate magnet torrent link'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setGeneratingMagnet(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeStream, episode, media]);

  const handleCopyMagnet = async () => {
    if (!generatedMagnet?.magnetUri) return;
    await navigator.clipboard
      ?.writeText(generatedMagnet.magnetUri)
      .catch(() => {});
    setCopiedMagnet(true);
    window.setTimeout(() => setCopiedMagnet(false), 1800);
  };

  const handleFastMagnetDownload = async (
    overrideUrl?: string,
    overrideFilename?: string
  ) => {
    const targetUrl = overrideUrl || activeStream?.url;
    if (!targetUrl) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const filename =
      overrideFilename ||
      generatedMagnet?.filename.replace(/\.torrent$/i, '') ||
      buildReleaseTorrentFilename(
        media.title,
        media.year,
        activeStream?.label || '1080p',
        episode
      );

    try {
      await runFastMultiStreamDownload({
        sourceUrl: targetUrl,
        filename,
        threads: 6,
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
                threads: 6,
                chunkProgress: [],
              }
        );
      } else {
        setDlProgress({
          status: 'error',
          downloadedBytes: 0,
          totalBytes: 0,
          speedBytesPerSec: 0,
          threads: 6,
          chunkProgress: [],
          errorMessage: (err as Error).message || 'Download failed',
        });
      }
    }
  };

  const handleResolveCustomMagnet = async () => {
    const trimmed = customUri.trim();
    if (!trimmed) {
      setCustomError('Paste a valid magnet:?xt=urn:btih:... link first.');
      return;
    }
    setResolvingCustom(true);
    setCustomError(null);
    setCustomResult(null);
    try {
      const result = await resolveCustomMagnetUri(trimmed);
      setCustomResult(result);
    } catch (err) {
      setCustomError(
        err instanceof Error ? err.message : 'Unable to resolve magnet URI'
      );
    } finally {
      setResolvingCustom(false);
    }
  };

  const dlPct =
    dlProgress && dlProgress.totalBytes > 0
      ? Math.min(
          100,
          Math.round((dlProgress.downloadedBytes / dlProgress.totalBytes) * 100)
        )
      : 0;

  const subtitleText = episode
    ? `Season ${episode.season}, Episode ${episode.episode} · ${episode.title}`
    : `${media.isUpcoming ? `Upcoming ${media.releaseDate ?? media.year}` : media.year} · ${
        media.kind === 'series' ? 'TV Series' : 'Feature Film'
      }`;

  const shortMagnetLabel = generatedMagnet
    ? `${formatShortHash(generatedMagnet.infoHash)}`
    : generatingMagnet
    ? 'Hashing...'
    : 'Ready';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Play or download ${media.title} via stream or magnet torrent`}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl my-auto rounded-2xl bg-[#161322] border border-white/15 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Media Banner */}
        <div className="relative px-4 sm:px-6 py-4 sm:py-5 border-b border-white/10 bg-[#12101C] flex items-center gap-4">
          {media.posterUrl && (
            <img
              src={media.posterUrl}
              alt={`${media.title} poster`}
              referrerPolicy="no-referrer"
              className="w-14 sm:w-16 aspect-[2/3] object-cover rounded-lg border border-white/15 shrink-0 shadow-md"
            />
          )}
          <div className="min-w-0 flex-1 pr-10">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#FFD592]">
              <span>{subtitleText}</span>
              <span className="inline-flex items-center gap-1 text-[#FF9A5C]">
                · <AudioLines className="w-3.5 h-3.5" /> Dolby Atmos
              </span>
            </div>
            <h2 className="mt-0.5 text-lg sm:text-xl font-semibold text-[#F3EFF8] truncate">
              {media.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#B9B2CE]">
              Select resolution to stream online, stream via magnet torrent, or fast-download.
            </p>
          </div>

          <button
            type="button"
            aria-label="Close playback options"
            onClick={onClose}
            className="absolute top-3.5 right-3.5 min-w-[44px] min-h-[44px] rounded-xl border border-white/15 bg-white/5 text-[#F3EFF8] hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          {/* Resolution Picker Grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#B9B2CE]">
                1. Choose Playback & Torrent Resolution
              </span>
              {activeStream && (
                <span className="text-[11px] text-[#FFD592] tabular-nums">
                  {activeStream.format} ·{' '}
                  {formatBytesHuman(activeStream.sizeBytes)}
                </span>
              )}
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
              role="group"
              aria-label="Resolution choices"
            >
              {STANDARD_STREAM_RESOLUTIONS.map((resLabel) => {
                const active = selectedResolution === resLabel;
                const matched =
                  resLabel === 'Auto'
                    ? autoResolvedStream
                    : streamSources.find((s) => s.label === resLabel);
                const headline =
                  resLabel === '2160p 4K'
                    ? '2160p 4K'
                    : resLabel === 'Auto'
                    ? `Auto (${autoResolvedStream?.label.split(' ')[0] ?? '1080p'})`
                    : resLabel;
                return (
                  <button
                    key={resLabel}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedResolution(resLabel)}
                    className={`min-h-[54px] rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#FFD592] bg-[#FFD592]/15 text-[#F3EFF8]'
                        : 'border-white/10 bg-[#1C1929]/70 text-[#B9B2CE] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F3EFF8] truncate">
                      {headline}
                    </div>
                    <div className="text-[11px] text-[#B9B2CE] tabular-nums truncate">
                      {matched
                        ? `${formatBytesHuman(matched.sizeBytes)}${
                            matched.bitrateMbps
                              ? ` · ${matched.bitrateMbps}M`
                              : ''
                          }`
                        : 'Adaptive'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Play / Stream via Magnet / Fast Download CTAs */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold text-[#B9B2CE] block">
              2. Launch Stream or Magnet Download
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  onStartPlayback({
                    media,
                    episode,
                    startAtSeconds,
                    preferredResolution: selectedResolution,
                    streamMode: 'magnet',
                    magnetInfoHash: generatedMagnet?.infoHash,
                    magnetUri: generatedMagnet?.magnetUri,
                  })
                }
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FFD592] transition-colors"
              >
                <Magnet className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  Stream via Magnet ({activeStream?.label.split(' ')[0] ?? 'HD'})
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onStartPlayback({
                    media,
                    episode,
                    startAtSeconds,
                    preferredResolution: selectedResolution,
                    streamMode: 'direct',
                  })
                }
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-white transition-colors"
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span className="truncate">
                  Stream Online (Direct)
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  !activeStream ||
                  dlProgress?.status === 'downloading' ||
                  dlProgress?.status === 'probing'
                }
                onClick={() => handleFastMagnetDownload()}
                className="flex-1 min-w-[200px] min-h-[44px] px-4 py-2 rounded-xl border border-[#FFD592]/35 bg-[#FFD592]/12 text-[#FFD592] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#FFD592]/20 disabled:opacity-50 transition-colors"
              >
                <Zap className="w-4 h-4 shrink-0" />
                Download via Magnet (6x Fast ·{' '}
                {activeStream ? formatBytesHuman(activeStream.sizeBytes) : 'MP4'})
              </button>

              {media.trailerKey && (
                <button
                  type="button"
                  onClick={() =>
                    onStartPlayback({
                      media,
                      episode,
                      startAtSeconds: 0,
                      preferredResolution: selectedResolution,
                      playbackMode: 'trailer',
                      streamMode: 'direct',
                    })
                  }
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-[#F3EFF8] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <Film className="w-3.5 h-3.5 text-[#FFD592]" />
                  Watch Trailer
                </button>
              )}
            </div>
          </div>

          {/* Live 6x Magnet WebSeed Download Progress */}
          {dlProgress && (
            <div className="rounded-xl border border-white/10 bg-[#0E0C16]/85 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="font-medium text-[#F3EFF8] truncate">
                  {dlProgress.status === 'probing' &&
                    'Connecting to magnet WebSeed peers...'}
                  {dlProgress.status === 'downloading' &&
                    `Downloading (${dlProgress.threads}x WebSeed streams) · ${formatBytesHuman(
                      dlProgress.speedBytesPerSec
                    )}/s`}
                  {dlProgress.status === 'assembling' &&
                    'Verifying & saving file...'}
                  {dlProgress.status === 'done' && 'Magnet download complete'}
                  {dlProgress.status === 'cancelled' && 'Download cancelled'}
                  {dlProgress.status === 'error' &&
                    (dlProgress.errorMessage || 'Download error')}
                </span>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-[#FFD592]">
                    {dlPct}% ({formatBytesHuman(dlProgress.downloadedBytes)} /{' '}
                    {formatBytesHuman(dlProgress.totalBytes)})
                  </span>
                  {(dlProgress.status === 'downloading' ||
                    dlProgress.status === 'probing') && (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      aria-label="Cancel magnet download"
                      className="text-[#B9B2CE] hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full transition-all"
                  style={{ width: `${dlPct}%`, background: 'var(--iris)' }}
                />
              </div>
            </div>
          )}

          {/* Resolution Magnet Link & .torrent Package */}
          <div className="rounded-xl border border-white/10 bg-[#1C1929]/55 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F3EFF8]">
                <Magnet className="w-4 h-4 text-[#FF9A5C]" />
                <span>WebSeed Magnet Torrent ({activeStream?.label ?? 'HD'})</span>
              </div>
              <span className="text-[11px] text-[#FFD592] tabular-nums">
                InfoHash: {shortMagnetLabel} · BEP-19 Ready
              </span>
            </div>

            {magnetError ? (
              <p className="text-xs text-[#F2576C]">{magnetError}</p>
            ) : (
              <>
                <div className="rounded-lg bg-[#0E0C16]/85 border border-white/10 px-3 py-2 text-[11px] font-mono text-[#B9B2CE] truncate select-all">
                  {generatingMagnet
                    ? 'Generating SHA-1 infoHash and BEP-19 WebSeed magnet link...'
                    : generatedMagnet?.magnetUri || ''}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!generatedMagnet}
                    onClick={handleCopyMagnet}
                    className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#FFD592] inline-flex items-center gap-1.5 hover:bg-white/10 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {copiedMagnet ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedMagnet ? 'Copied Magnet URI' : 'Copy Magnet URI'}
                  </button>

                  {generatedMagnet && (
                    <>
                      <a
                        href={generatedMagnet.downloadUrl}
                        download={generatedMagnet.filename}
                        className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5 text-[#FF9A5C]" />
                        Download .torrent
                      </a>

                      <a
                        href={generatedMagnet.magnetUri}
                        className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/10 text-xs font-medium text-[#B9B2CE] hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open in Torrent App
                      </a>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Optional Custom Magnet URI Resolver */}
          <div className="rounded-xl border border-white/10 bg-[#12101C]/80 overflow-hidden">
            <button
              type="button"
              aria-expanded={customExpanded}
              onClick={() => setCustomExpanded((v) => !v)}
              className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#B9B2CE] hover:text-[#F3EFF8] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Magnet className="w-3.5 h-3.5 text-[#FFD592]" />
                Paste custom magnet:? link to stream or download
              </span>
              {customExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {customExpanded && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/10">
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <input
                    type="text"
                    value={customUri}
                    onChange={(e) => setCustomUri(e.target.value)}
                    placeholder="magnet:?xt=urn:btih:...&dn=...&ws=..."
                    aria-label="Custom magnet URI"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#0E0C16] border border-white/15 text-xs text-[#F3EFF8] placeholder:text-[#B9B2CE]/50 focus:outline-none focus:border-[#FFD592]"
                  />
                  <button
                    type="button"
                    disabled={resolvingCustom}
                    onClick={handleResolveCustomMagnet}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#FFD592] text-[#0E0C16] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white disabled:opacity-50 whitespace-nowrap"
                  >
                    {resolvingCustom && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    {resolvingCustom ? 'Resolving...' : 'Resolve Magnet'}
                  </button>
                </div>

                {customError && (
                  <p className="text-xs text-[#F2576C]">{customError}</p>
                )}

                {customResult && (
                  <div className="rounded-lg border border-[#FFD592]/30 bg-[#0E0C16]/75 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F3EFF8] truncate">
                        {customResult.displayName}
                      </span>
                      <span className="text-[11px] text-[#FFD592] tabular-nums">
                        {formatShortHash(customResult.infoHash)} ·{' '}
                        {customResult.trackers.length} trackers ·{' '}
                        {customResult.mode === 'webseed'
                          ? 'WebSeed Stream'
                          : customResult.mode === 'archive-match'
                          ? 'Archive Stream Matched'
                          : 'P2P Swarm'}
                      </span>
                    </div>

                    {customResult.message && (
                      <p className="text-[11px] text-[#B9B2CE]">
                        {customResult.message}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {customResult.streamUrl ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onStartPlayback({
                                media,
                                episode,
                                startAtSeconds: 0,
                                preferredResolution: selectedResolution,
                                streamMode: 'magnet',
                                magnetInfoHash: customResult.infoHash,
                                magnetUri: customUri.trim(),
                                customStreamUrl: customResult.streamUrl,
                              })
                            }
                            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FFD592]"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Stream Custom Magnet
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleFastMagnetDownload(
                                customResult.streamUrl,
                                `${customResult.displayName.replace(
                                  /[^\w.-]+/g,
                                  '_'
                                )}.mp4`
                              )
                            }
                            className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-white/10"
                          >
                            <Zap className="w-3.5 h-3.5 text-[#FFD592]" />
                            Download Magnet (6x)
                          </button>
                        </>
                      ) : (
                        <a
                          href={customUri.trim()}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open in External Torrent Client
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
