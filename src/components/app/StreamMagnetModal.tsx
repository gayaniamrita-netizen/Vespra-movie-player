import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileDown,
  FileUp,
  Film,
  FolderOpen,
  Loader2,
  Magnet,
  Play,
  Radio,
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
  StreamSource,
} from '../../utils/libraryEngine';
import {
  buildReleaseTorrentFilename,
  checkExactTitleMatchStream,
  CustomMagnetResolutionResult,
  ExactTitleMatchResponse,
  formatShortHash,
  generateMagnetForStream,
  ResolvedGeneratedMagnet,
  resolveCustomMagnetUri,
} from '../../utils/magnetEngine';
import { seedLocalFileWithWebTorrent } from '../../utils/webtorrentClient';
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

  const baseStreams = useMemo(
    () => getEffectiveStreamSources(media, episode),
    [episode, media]
  );

  const [exactMatchLoading, setExactMatchLoading] = useState(false);
  const [exactMatchInfo, setExactMatchInfo] =
    useState<ExactTitleMatchResponse | null>(null);
  const [localAttachedFile, setLocalAttachedFile] = useState<{
    file: File;
    url: string;
    name: string;
    sizeBytes: number;
  } | null>(null);
  const [localFileWarning, setLocalFileWarning] = useState<string | null>(null);
  const [seedingState, setSeedingState] = useState<{
    loading: boolean;
    magnetUri?: string;
    infoHash?: string;
    error?: string;
  }>({ loading: false });
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const torrentFileInputRef = useRef<HTMLInputElement | null>(null);

  const streamSources: StreamSource[] = useMemo(() => {
    if (localAttachedFile) {
      return [
        {
          label: '1080p Full HD',
          resolutionHeight: 1080,
          url: localAttachedFile.url,
          format: 'Local Video · Exact Match',
          sizeBytes: localAttachedFile.sizeBytes,
        },
      ];
    }
    if (baseStreams.length > 0) return baseStreams;
    if (exactMatchInfo?.exactMatchFound && exactMatchInfo.streamSources.length > 0) {
      return exactMatchInfo.streamSources;
    }
    return [];
  }, [baseStreams, exactMatchInfo, localAttachedFile]);

  const localOrExactFileUrl =
    localAttachedFile?.url ?? episode?.fileUrl ?? media.fileUrl;
  const hasExactFullStream = Boolean(localOrExactFileUrl || streamSources.length > 0);
  const resolvedTrailerKey = media.trailerKey || exactMatchInfo?.trailerKey;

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

  const [customExpanded, setCustomExpanded] = useState(true);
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
    setLocalFileWarning(null);
  }, [media.id, episode?.id, request.preferredResolution]);

  // Verify exact-name open-access stream/torrent match for this exact movie or TV episode
  useEffect(() => {
    if (baseStreams.length > 0 || episode?.fileUrl || media.fileUrl) {
      setExactMatchInfo({
        exactMatchFound: true,
        matchedTitle: media.title,
        streamSources: baseStreams,
        sourceNote: `Exact title media attached for "${media.title}".`,
      });
      return;
    }

    let cancelled = false;
    setExactMatchLoading(true);
    setExactMatchInfo(null);

    checkExactTitleMatchStream({
      title: media.title,
      kind: media.kind,
      year: media.year,
      isUpcoming: media.isUpcoming,
      episode: episode ? { season: episode.season, episode: episode.episode } : undefined,
    })
      .then((res) => {
        if (!cancelled) {
          setExactMatchInfo(res);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setExactMatchLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [baseStreams, episode, media.fileUrl, media.isUpcoming, media.kind, media.title, media.year]);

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
    let cancelled = false;
    setGeneratingMagnet(true);
    setMagnetError(null);

    const effectiveResLabel =
      selectedResolution === 'Auto'
        ? autoResolvedStream?.label || '1080p Full HD'
        : selectedResolution;

    generateMagnetForStream({
      media,
      episode,
      stream:
        activeStream && !activeStream.url.startsWith('blob:')
          ? activeStream
          : undefined,
      resolutionLabel: effectiveResLabel,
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
  }, [activeStream, autoResolvedStream, episode, media, selectedResolution]);

  const handleCopyMagnet = async () => {
    if (!generatedMagnet?.magnetUri) return;
    await navigator.clipboard
      ?.writeText(generatedMagnet.magnetUri)
      .catch(() => {});
    setCopiedMagnet(true);
    window.setTimeout(() => setCopiedMagnet(false), 1800);
  };

  const handleLocalFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLocalFileWarning(null);
    setSeedingState({ loading: false });
    const objectUrl = URL.createObjectURL(file);
    setLocalAttachedFile({
      file,
      url: objectUrl,
      name: file.name,
      sizeBytes: file.size,
    });
  };

  const handleTorrentFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLocalFileWarning(null);
    onStartPlayback({
      media,
      episode,
      startAtSeconds,
      preferredResolution: selectedResolution,
      streamMode: 'webtorrent',
      torrentFile: file,
    });
  };

  const handleSeedLocalFile = async () => {
    if (!localAttachedFile?.file) return;
    setSeedingState({ loading: true });
    try {
      const seeded = await seedLocalFileWithWebTorrent(localAttachedFile.file);
      setSeedingState({
        loading: false,
        infoHash: seeded.infoHash,
        magnetUri: seeded.magnetUri,
      });
    } catch (err) {
      setSeedingState({
        loading: false,
        error:
          err instanceof Error ? err.message : 'Unable to seed file via WebTorrent.',
      });
    }
  };

  const handleFastMagnetDownload = async (
    overrideUrl?: string,
    overrideFilename?: string
  ) => {
    const targetUrl = overrideUrl || activeStream?.url;
    if (!targetUrl || targetUrl.startsWith('blob:')) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const filename =
      overrideFilename ||
      generatedMagnet?.filename.replace(/\.torrent$/i, '') ||
      buildReleaseTorrentFilename(
        media.title,
        media.year,
        activeStream?.label || selectedResolution || '1080p',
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
      const result = await resolveCustomMagnetUri(trimmed, {
        title: media.title,
        year: media.year,
        episode: episode
          ? { season: episode.season, episode: episode.episode }
          : undefined,
      });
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

  const archiveTorrentUrl = exactMatchInfo?.torrentInfo?.torrentUrl;
  const archiveTorrentFilename = exactMatchInfo?.torrentInfo?.filename;

  const canDirectStreamRemote =
    Boolean(activeStream && !activeStream.url.startsWith('blob:')) &&
    hasExactFullStream;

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
              WebTorrent P2P streaming, resolution selector &amp; torrent download options.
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
          {/* WebTorrent Lookup Status Banner */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
              hasExactFullStream
                ? 'border-emerald-400/35 bg-emerald-500/10 text-[#F3EFF8]'
                : 'border-[#FFD592]/35 bg-[#FFD592]/10 text-[#F3EFF8]'
            }`}
          >
            {exactMatchLoading ? (
              <Loader2 className="w-4 h-4 text-[#FFD592] shrink-0 mt-0.5 animate-spin" />
            ) : hasExactFullStream ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#FFD592] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-semibold">
                {exactMatchLoading
                  ? `Searching WebTorrent sources for "${media.title}"...`
                  : hasExactFullStream
                  ? `WebTorrent stream ready: "${
                      localAttachedFile?.name ||
                      exactMatchInfo?.matchedTitle ||
                      media.title
                    }"`
                  : `Ready to stream or download "${media.title}" via WebTorrent`}
              </p>
              <p className="text-[11px] text-[#B9B2CE]">
                {exactMatchLoading
                  ? 'Checking open-access BitTorrent archives for streams and .torrent downloads.'
                  : hasExactFullStream
                  ? 'Choose your preferred resolution below to stream online via WebTorrent or download directly.'
                  : 'No public open-access .torrent was found for this title. Watch the trailer, load a .torrent file, or paste any magnet:? link below to stream or download via WebTorrent.'}
              </p>
            </div>
          </div>

          {/* Resolution Picker Grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#B9B2CE]">
                1. Choose Playback & Torrent Resolution
              </span>
              {activeStream && (
                <span className="text-[11px] text-[#FFD592] tabular-nums">
                  {activeStream.format}
                  {activeStream.sizeBytes
                    ? ` · ${formatBytesHuman(activeStream.sizeBytes)}`
                    : ''}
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
                    ? `Auto (${
                        autoResolvedStream?.label.split(' ')[0] ?? 'HD'
                      })`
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
                        : hasExactFullStream
                        ? 'Available'
                        : 'Target tier'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Play / Stream via Magnet / Trailer / Local File */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold text-[#B9B2CE] block">
              2. Stream via WebTorrent or Download
            </span>

            {hasExactFullStream ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onStartPlayback({
                        media,
                        episode,
                        startAtSeconds,
                        preferredResolution: selectedResolution,
                        streamMode:
                          !localAttachedFile &&
                          (generatedMagnet?.magnetUri || archiveTorrentUrl)
                            ? 'webtorrent'
                            : 'magnet',
                        magnetInfoHash: generatedMagnet?.infoHash,
                        magnetUri: generatedMagnet?.magnetUri,
                        torrentUrl:
                          !localAttachedFile && archiveTorrentUrl && archiveTorrentFilename
                            ? `/api/torrents/archive-file?url=${encodeURIComponent(
                                archiveTorrentUrl
                              )}&filename=${encodeURIComponent(archiveTorrentFilename)}`
                            : undefined,
                        customStreamUrl:
                          localAttachedFile?.url ?? activeStream?.url,
                      })
                    }
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FFD592] transition-colors"
                  >
                    <Magnet className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Stream via WebTorrent ({activeStream?.label.split(' ')[0] ?? 'HD'})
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
                        customStreamUrl:
                          localAttachedFile?.url ?? activeStream?.url,
                      })
                    }
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-white transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">Stream Online (Direct)</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canDirectStreamRemote && (
                    <button
                      type="button"
                      disabled={
                        dlProgress?.status === 'downloading' ||
                        dlProgress?.status === 'probing'
                      }
                      onClick={() => handleFastMagnetDownload()}
                      className="flex-1 min-w-[200px] min-h-[44px] px-4 py-2 rounded-xl border border-[#FFD592]/35 bg-[#FFD592]/12 text-[#FFD592] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#FFD592]/20 disabled:opacity-50 transition-colors"
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      Download via Magnet (6x Fast ·{' '}
                      {activeStream
                        ? formatBytesHuman(activeStream.sizeBytes)
                        : 'MP4'}
                      )
                    </button>
                  )}

                  {resolvedTrailerKey && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartPlayback({
                          media: { ...media, trailerKey: resolvedTrailerKey },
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

                  {localAttachedFile && (
                    <button
                      type="button"
                      disabled={seedingState.loading}
                      onClick={handleSeedLocalFile}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-400/35 bg-emerald-500/12 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      {seedingState.loading
                        ? 'Seeding...'
                        : seedingState.magnetUri
                        ? 'Seeding via WebTorrent'
                        : 'Seed via WebTorrent'}
                    </button>
                  )}
                </div>

                {seedingState.magnetUri && (
                  <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/10 p-2.5 text-[11px] text-[#F3EFF8] space-y-1">
                    <div className="font-semibold text-emerald-300">
                      Live WebTorrent P2P Seed Active ({formatShortHash(seedingState.infoHash || '')})
                    </div>
                    <div className="font-mono text-[#B9B2CE] truncate select-all">
                      {seedingState.magnetUri}
                    </div>
                  </div>
                )}
                {seedingState.error && (
                  <p className="text-xs text-[#F2576C]">{seedingState.error}</p>
                )}
              </>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {resolvedTrailerKey ? (
                    <button
                      type="button"
                      onClick={() =>
                        onStartPlayback({
                          media: { ...media, trailerKey: resolvedTrailerKey },
                          episode,
                          startAtSeconds: 0,
                          preferredResolution: selectedResolution,
                          playbackMode: 'trailer',
                          streamMode: 'direct',
                        })
                      }
                      className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FFD592] transition-colors"
                    >
                      <Film className="w-4 h-4 shrink-0" />
                      <span className="truncate">Play Trailer</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCustomExpanded(true)}
                      className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FFD592] transition-colors"
                    >
                      <Magnet className="w-4 h-4 shrink-0" />
                      <span className="truncate">Stream Magnet P2P</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => torrentFileInputRef.current?.click()}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#FFD592]/40 bg-[#FFD592]/15 text-[#FFD592] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FFD592]/25 transition-colors"
                  >
                    <FileUp className="w-4 h-4 shrink-0" />
                    <span className="truncate">Stream .torrent</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => localFileInputRef.current?.click()}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-white transition-colors"
                  >
                    <FolderOpen className="w-4 h-4 shrink-0" />
                    <span className="truncate">Attach Video File</span>
                  </button>
                </div>

                <input
                  ref={localFileInputRef}
                  type="file"
                  accept="video/*,.mp4,.mkv,.webm,.mov"
                  className="hidden"
                  onChange={handleLocalFileSelected}
                />
                <input
                  ref={torrentFileInputRef}
                  type="file"
                  accept=".torrent,application/x-bittorrent"
                  className="hidden"
                  onChange={handleTorrentFileSelected}
                />

                {localFileWarning && (
                  <p className="text-xs text-[#F2576C]">{localFileWarning}</p>
                )}
              </div>
            )}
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
                <span>
                  WebTorrent Magnet Link (
                  {activeStream?.label ??
                    (selectedResolution === 'Auto'
                      ? '1080p Full HD'
                      : selectedResolution)}
                  )
                </span>
              </div>
              <span className="text-[11px] text-[#FFD592] tabular-nums">
                InfoHash: {shortMagnetLabel} ·{' '}
                {generatedMagnet?.streamUrl ? 'WebSeed Ready' : 'Magnet Ready'}
              </span>
            </div>

            {magnetError ? (
              <p className="text-xs text-[#F2576C]">{magnetError}</p>
            ) : (
              <>
                <div className="rounded-lg bg-[#0E0C16]/85 border border-white/10 px-3 py-2 text-[11px] font-mono text-[#B9B2CE] truncate select-all">
                  {generatingMagnet
                    ? 'Generating SHA-1 infoHash and WebTorrent magnet link...'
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

                  {archiveTorrentUrl && archiveTorrentFilename ? (
                    <a
                      href={`/api/torrents/archive-file?url=${encodeURIComponent(
                        archiveTorrentUrl
                      )}&filename=${encodeURIComponent(archiveTorrentFilename)}`}
                      download={archiveTorrentFilename}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5 text-[#FF9A5C]" />
                      Download Verified .torrent
                    </a>
                  ) : (
                    generatedMagnet && (
                      <a
                        href={generatedMagnet.downloadUrl}
                        download={generatedMagnet.filename}
                        className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5 text-[#FF9A5C]" />
                        Download .torrent
                      </a>
                    )
                  )}

                  {generatedMagnet && (
                    <a
                      href={generatedMagnet.magnetUri}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg border border-white/10 text-xs font-medium text-[#B9B2CE] hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open in Torrent App
                    </a>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Custom Magnet URI Resolver (With Exact Title Guard) */}
          <div className="rounded-xl border border-white/10 bg-[#12101C]/80 overflow-hidden">
            <button
              type="button"
              aria-expanded={customExpanded}
              onClick={() => setCustomExpanded((v) => !v)}
              className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#B9B2CE] hover:text-[#F3EFF8] transition-colors"
            >
                <span className="inline-flex items-center gap-2">
                  <Magnet className="w-3.5 h-3.5 text-[#FFD592]" />
                  Stream or Download via WebTorrent (magnet:? link)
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
                      placeholder={`magnet:?xt=urn:btih:...&dn=${encodeURIComponent(
                        media.title
                      )}`}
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
                      {resolvingCustom ? 'Resolving...' : 'Load in WebTorrent'}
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
                          {customResult.mode === 'webseed'
                            ? 'WebSeed Stream Ready'
                            : customResult.mode === 'archive-match'
                            ? 'Archive Stream Ready'
                            : 'WebTorrent P2P Ready'}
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
                                  streamMode: 'webtorrent',
                                  magnetInfoHash: customResult.infoHash,
                                  magnetUri: customUri.trim(),
                                  customStreamUrl: customResult.streamUrl,
                                })
                              }
                              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FFD592]"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              Stream via WebTorrent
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
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onStartPlayback({
                                  media,
                                  episode,
                                  startAtSeconds: 0,
                                  preferredResolution: selectedResolution,
                                  streamMode: 'webtorrent',
                                  magnetInfoHash: customResult.infoHash,
                                  magnetUri: customUri.trim(),
                                })
                              }
                              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FFD592]"
                            >
                              <Magnet className="w-3.5 h-3.5" />
                              Stream P2P via WebTorrent
                            </button>

                            <a
                              href={customUri.trim()}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Download in Torrent App
                            </a>
                          </>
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
