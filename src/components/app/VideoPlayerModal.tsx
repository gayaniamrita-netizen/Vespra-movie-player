import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Captions,
  Check,
  Film,
  Magnet,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BUILTIN_SUBTITLE_TRACKS } from '../../data/librarySeed';
import {
  applyDolbyAtmosToVideo,
  AtmosMode,
  getAtmosProfileConfig,
  isAtmosActive,
  nextAtmosMode,
} from '../../utils/atmosAudio';
import {
  ChapterMark,
  EpisodeItem,
  formatBytesHuman,
  getEffectiveStreamSources,
  MediaItem,
  selectStreamByResolution,
} from '../../utils/libraryEngine';
import { formatShortHash } from '../../utils/magnetEngine';
import { formatTimecode } from '../../utils/scrollMath';
import { findActiveCue, parseSubtitles, SubtitleCue } from '../../utils/subtitleParser';
import {
  startWebTorrentSession,
  type WebTorrentSessionHandle,
  type WebTorrentStreamStats,
} from '../../utils/webtorrentClient';

export interface ActivePlaybackTarget {
  media: MediaItem;
  episode?: EpisodeItem;
  startAtSeconds?: number;
  preferredResolution?: string;
  playbackMode?: 'stream' | 'trailer';
  streamMode?: 'direct' | 'magnet' | 'webtorrent';
  magnetInfoHash?: string;
  magnetUri?: string;
  torrentFile?: File;
  torrentUrl?: string;
  customStreamUrl?: string;
}

interface VideoPlayerModalProps {
  target: ActivePlaybackTarget;
  dualSubtitles: boolean;
  onToggleDualSubtitles: () => void;
  onSaveProgress: (
    mediaId: string,
    episodeId: string | undefined,
    seconds: number,
    finished: boolean,
    watchedMinutesDelta: number
  ) => void;
  onPlayNextEpisode?: (nextEpisode: EpisodeItem) => void;
  onClose: () => void;
}

export function VideoPlayerModal({
  target,
  dualSubtitles,
  onToggleDualSubtitles,
  onSaveProgress,
  onPlayNextEpisode,
  onClose,
}: VideoPlayerModalProps) {
  const { media, episode } = target;
  const title = episode
    ? `${media.title} · S${episode.season} E${episode.episode}: ${episode.title}`
    : media.title;
  const plot = episode ? episode.plot : media.synopsis;
  const artClass = episode ? episode.artClass : media.artClass;
  const localFileUrl = episode?.fileUrl ?? media.fileUrl;

  const streamSources = useMemo(
    () => getEffectiveStreamSources(media, episode),
    [episode, media]
  );

  const [selectedResolution, setSelectedResolution] = useState<string>(
    target.preferredResolution || 'Auto'
  );
  const isWebTorrentTarget =
    target.streamMode === 'webtorrent' &&
    Boolean(target.magnetUri || target.torrentFile || target.torrentUrl);
  const hasPlayableFile = Boolean(
    localFileUrl ||
      target.customStreamUrl ||
      isWebTorrentTarget ||
      streamSources.length > 0
  );
  const [playbackMode, setPlaybackMode] = useState<'stream' | 'trailer'>(
    target.playbackMode ?? (!hasPlayableFile && media.trailerKey ? 'trailer' : 'stream')
  );
  const [atmosMode, setAtmosMode] = useState<AtmosMode>('cinema');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);
  const [wtStats, setWtStats] = useState<WebTorrentStreamStats | null>(null);
  const wtHandleRef = useRef<WebTorrentSessionHandle | null>(null);

  const activeStream = useMemo(
    () => selectStreamByResolution(streamSources, selectedResolution),
    [selectedResolution, streamSources]
  );

  const videoSrc = useMemo(() => {
    if (playbackMode === 'trailer' && media.trailerKey) return undefined;
    if (localFileUrl) return localFileUrl;
    if (isWebTorrentTarget) {
      if (wtStats?.streamUrl) return wtStats.streamUrl;
      return undefined;
    }
    if (target.customStreamUrl) {
      return target.customStreamUrl.startsWith('blob:') ||
        target.customStreamUrl.startsWith('/api/')
        ? target.customStreamUrl
        : `/api/download/stream?url=${encodeURIComponent(target.customStreamUrl)}`;
    }
    if (activeStream) {
      return `/api/download/stream?url=${encodeURIComponent(activeStream.url)}`;
    }
    return undefined;
  }, [
    activeStream,
    isWebTorrentTarget,
    localFileUrl,
    media.trailerKey,
    playbackMode,
    target.customStreamUrl,
    wtStats?.streamUrl,
  ]);

  const atmosProfile = getAtmosProfileConfig(atmosMode);
  const shortMagnetHash =
    wtStats?.infoHash || target.magnetInfoHash
      ? formatShortHash(wtStats?.infoHash || target.magnetInfoHash || '')
      : '';

  const qualityDisplay =
    playbackMode === 'trailer' && media.trailerKey
      ? 'TMDB Official Trailer · HD'
      : isWebTorrentTarget
      ? `WebTorrent P2P · ${selectedResolution}`
      : target.customStreamUrl
      ? `Custom Magnet Stream · ${selectedResolution}`
      : activeStream
      ? `${activeStream.label}${
          activeStream.bitrateMbps ? ` · ${activeStream.bitrateMbps} Mbps` : ''
        }`
      : episode
      ? episode.quality
      : media.quality;

  const initialDuration = episode ? episode.durationSeconds : media.durationSeconds;
  const initialTime =
    target.startAtSeconds ??
    (episode ? episode.progressSeconds : media.progressSeconds);

  const [duration, setDuration] = useState(Math.max(1, initialDuration));
  const [currentTime, setCurrentTime] = useState(
    initialTime >= initialDuration - 5 ? 0 : initialTime
  );
  const [playing, setPlaying] = useState(true);
  const [showTitleCard, setShowTitleCard] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [selectedSubId, setSelectedSubId] = useState<string>('si');
  const [customSubTrack, setCustomSubTrack] = useState<{
    name: string;
    cues: SubtitleCue[];
  } | null>(null);
  const [hoverPercent, setHoverPercent] = useState<number | null>(null);

  // Fullscreen & Auto-Hide Controls State
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [cinemaFullscreen, setCinemaFullscreen] = useState(false);
  const isFullscreen = nativeFullscreen || cinemaFullscreen;
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showEndingOverlay, setShowEndingOverlay] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const secondsPlayedRef = useRef(0);
  const savedOnExitRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);

  const nextEpisode = useMemo(() => {
    if (!episode || !media.episodes) return undefined;
    const idx = media.episodes.findIndex((e) => e.id === episode.id);
    if (idx >= 0 && idx + 1 < media.episodes.length) {
      return media.episodes[idx + 1];
    }
    return undefined;
  }, [episode, media.episodes]);

  const chapters: ChapterMark[] = useMemo(() => {
    if (media.chapters.length > 0 && !episode) return media.chapters;
    return [
      { title: 'Opening', atSeconds: 0 },
      { title: 'Act I', atSeconds: Math.round(duration * 0.22) },
      { title: 'Act II', atSeconds: Math.round(duration * 0.52) },
      { title: 'Finale', atSeconds: Math.round(duration * 0.8) },
    ];
  }, [duration, episode, media.chapters]);

  useEffect(() => {
    setShowTitleCard(true);
    setShowEndingOverlay(false);
    setStreamError(null);
    setSelectedResolution(target.preferredResolution || 'Auto');
    setPlaybackMode(
      target.playbackMode ?? (!hasPlayableFile && media.trailerKey ? 'trailer' : 'stream')
    );
    const id = window.setTimeout(() => setShowTitleCard(false), 1800);
    return () => window.clearTimeout(id);
  }, [hasPlayableFile, media.id, media.trailerKey, episode?.id, target.preferredResolution, target.playbackMode]);

  // Mount & clean up live browser WebTorrent P2P session when streamMode === 'webtorrent'
  useEffect(() => {
    if (!isWebTorrentTarget || playbackMode === 'trailer') {
      wtHandleRef.current?.stop();
      wtHandleRef.current = null;
      setWtStats(null);
      return;
    }

    const src = target.torrentFile ?? target.torrentUrl ?? target.magnetUri;
    if (!src) return;

    const handle = startWebTorrentSession({
      source: src,
      expectedTitle: media.title,
      expectedYear: media.year,
      episode: episode
        ? { season: episode.season, episode: episode.episode }
        : undefined,
      preferredResolution: selectedResolution,
      fallbackWebSeedUrl: target.customStreamUrl,
      onUpdate: (stats) => {
        setWtStats(stats);
        if (stats.status === 'error') {
          setStreamError(stats.error || 'WebTorrent playback unavailable.');
        }
      },
    });
    wtHandleRef.current = handle;

    return () => {
      handle.stop();
      wtHandleRef.current = null;
    };
  }, [
    episode,
    isWebTorrentTarget,
    media.title,
    media.year,
    playbackMode,
    selectedResolution,
    target.customStreamUrl,
    target.magnetUri,
    target.torrentFile,
    target.torrentUrl,
  ]);

  // Sync HTMLVideoElement play/pause/volume/speed & Dolby Atmos spatial DSP
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoSrc) return;
    vid.volume = muted ? 0 : volume;
    vid.playbackRate = playbackRate;
    applyDolbyAtmosToVideo(vid, atmosMode);
    if (playing) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [playing, muted, volume, playbackRate, videoSrc, atmosMode]);

  // Listen for native fullscreenchange so state always matches browser Esc / F11 exit
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setNativeFullscreen(active);
      if (!active) {
        setCinemaFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-hide custom player controls while watching in fullscreen mode
  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearIdleTimer();
    if (
      isFullscreen &&
      playing &&
      !settingsOpen &&
      !showEndingOverlay &&
      !showTitleCard &&
      !streamError
    ) {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2400);
    }
  }, [
    clearIdleTimer,
    isFullscreen,
    playing,
    settingsOpen,
    showEndingOverlay,
    showTitleCard,
    streamError,
  ]);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  useEffect(() => {
    if (!isFullscreen || !playing || settingsOpen || showEndingOverlay) {
      clearIdleTimer();
      setControlsVisible(true);
      return;
    }
    scheduleAutoHide();
    return () => clearIdleTimer();
  }, [
    clearIdleTimer,
    isFullscreen,
    playing,
    scheduleAutoHide,
    settingsOpen,
    showEndingOverlay,
  ]);

  // Procedural cinema canvas loop fallback (only if neither stream nor trailer is active)
  useEffect(() => {
    if (videoSrc || (playbackMode === 'trailer' && media.trailerKey)) return;
    let lastTick = performance.now();
    let lastStateSync = lastTick;
    let localTime = currentTime;

    const paintCanvas = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const t = now * 0.0005;

      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0D1322');
      grad.addColorStop(0.55, '#1B182C');
      grad.addColorStop(1, '#09080F');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const orbX = w * (0.35 + Math.sin(t * 0.9) * 0.2);
      const orbY = h * (0.4 + Math.cos(t * 0.7) * 0.14);
      const rad = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, w * 0.42);
      rad.addColorStop(0, 'rgba(255, 154, 92, 0.26)');
      rad.addColorStop(0.45, 'rgba(201, 50, 94, 0.15)');
      rad.addColorStop(1, 'rgba(14, 12, 22, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(8, 7, 13, 0.55)';
      ctx.fillRect(0, h * 0.72, w, h * 0.28);
    };

    paintCanvas(lastTick);

    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;

      if (playing && !showEndingOverlay) {
        const advance = dt * playbackRate;
        secondsPlayedRef.current += advance;
        localTime = Math.min(duration, localTime + advance);

        if (now - lastStateSync >= 500 || localTime >= duration) {
          lastStateSync = now;
          setCurrentTime(localTime);
          if (localTime >= duration) {
            setPlaying(false);
            setShowEndingOverlay(true);
          }
        }
        paintCanvas(now);
      }
    }, 100);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration, media.trailerKey, playbackMode, playbackRate, playing, showEndingOverlay, videoSrc]);

  const commitProgress = useCallback(
    (finishedOverride?: boolean) => {
      if (savedOnExitRef.current) return;
      savedOnExitRef.current = true;
      const isFinished =
        finishedOverride ?? currentTime >= duration * 0.95;
      const minutesWatched = Math.max(
        1,
        Math.round(secondsPlayedRef.current / 60)
      );
      onSaveProgress(
        media.id,
        episode?.id,
        Math.round(currentTime),
        isFinished,
        minutesWatched
      );
    },
    [currentTime, duration, episode?.id, media.id, onSaveProgress]
  );

  const handleClose = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    commitProgress();
    onClose();
  }, [commitProgress, onClose]);

  const seekTo = useCallback(
    (nextSeconds: number) => {
      const clamped = Math.max(0, Math.min(duration, nextSeconds));
      setCurrentTime(clamped);
      setShowEndingOverlay(false);
      if (videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
      wakeControls();
    },
    [duration, wakeControls]
  );

  const handleResolutionSwitch = (nextResolution: string) => {
    pendingSeekRef.current = currentTime;
    setStreamError(null);
    setPlaybackMode('stream');
    setSelectedResolution(nextResolution);
    wakeControls();
  };

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (isFullscreen) {
      setCinemaFullscreen(false);
      setControlsVisible(true);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return;
    }
    setCinemaFullscreen(true);
    setControlsVisible(true);
    el?.requestFullscreen?.()
      .then(() => setNativeFullscreen(true))
      .catch(() => {
        // Cinema full-viewport mode remains active cleanly in iframe sandboxes
      });
  }, [isFullscreen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      wakeControls();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (isFullscreen) {
          toggleFullscreen();
        } else {
          handleClose();
        }
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowTitleCard(false);
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - 10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + 10);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAtmosMode((prev) => nextAtmosMode(prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentTime,
    handleClose,
    isFullscreen,
    seekTo,
    settingsOpen,
    toggleFullscreen,
    wakeControls,
  ]);

  const handleSubtitleUpload = async (file: File) => {
    const text = await file.text();
    const cues = parseSubtitles(text);
    setCustomSubTrack({ name: file.name, cues });
    setSelectedSubId('custom');
  };

  const activeSubtitleDisplay = useMemo(() => {
    if (selectedSubId === 'off') return null;

    if (selectedSubId === 'custom' && customSubTrack) {
      const cue = findActiveCue(customSubTrack.cues, currentTime);
      if (!cue) return null;
      return { original: '', translated: cue.text, langCode: 'en' };
    }

    const track = BUILTIN_SUBTITLE_TRACKS.find((t) => t.id === selectedSubId);
    if (!track) return null;
    const match =
      track.cues.find(
        (c) => currentTime >= c.startSeconds && currentTime <= c.endSeconds
      ) ?? track.cues[0];
    return {
      original: dualSubtitles ? match.original : '',
      translated: match.translated,
      langCode: track.langCode,
    };
  }, [customSubTrack, currentTime, dualSubtitles, selectedSubId]);

  const progressPct = Math.min(100, Math.max(0, (currentTime / duration) * 100));
  const hoverSeconds =
    hoverPercent !== null ? Math.round((hoverPercent / 100) * duration) : null;

  const isPlayingTrailer = playbackMode === 'trailer' && Boolean(media.trailerKey);
  const autoResolvedLabel =
    selectStreamByResolution(streamSources, 'Auto')?.label ?? '1080p Full HD';

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Vespera player: ${title}`}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-controls-visible={controlsVisible ? 'true' : 'false'}
      onMouseMove={wakeControls}
      onPointerMove={wakeControls}
      onTouchStart={wakeControls}
      className={`fixed inset-0 z-50 bg-black flex flex-col justify-between select-none overflow-hidden ${
        isFullscreen && !controlsVisible ? 'cursor-none' : ''
      }`}
    >
      {/* Top Player Bar (Floats edge-to-edge and auto-hides in Fullscreen) */}
      <div
        className={`${
          isFullscreen
            ? 'absolute top-0 inset-x-0 z-30'
            : 'relative z-30'
        } flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-3 sm:py-4 bg-gradient-to-b from-black/90 via-black/55 to-transparent transition-all duration-300 ${
          isFullscreen && !controlsVisible
            ? 'opacity-0 -translate-y-3 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-[#FFD592] font-medium tabular-nums">
            <span className="truncate">{qualityDisplay}</span>
            {(target.streamMode === 'magnet' || isWebTorrentTarget) && !isPlayingTrailer && (
              <span className="inline-flex items-center gap-1 rounded bg-[#FF9A5C]/20 border border-[#FF9A5C]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#FFD592]">
                <Magnet className="w-3 h-3 text-[#FF9A5C]" />
                {isWebTorrentTarget
                  ? `WebTorrent P2P · ${wtStats?.numPeers ?? 0} peers · ${formatBytesHuman(
                      wtStats?.downloadSpeedBps ?? 0
                    )}/s · ${Math.round((wtStats?.progress ?? 0) * 100)}%`
                  : `Magnet WebSeed${shortMagnetHash ? ` · ${shortMagnetHash}` : ''}`}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[#F3EFF8]/90">
              · <AudioLines className="w-3.5 h-3.5 text-[#FF9A5C]" />
              {atmosProfile.badgeText}
            </span>
            {buffering && <span>· Buffering...</span>}
          </div>
          <h2 className="text-sm sm:text-lg font-semibold text-[#F3EFF8] truncate">
            {title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Quick Resolution Selector on narrow mobile (<640px) */}
          <div className="flex sm:hidden items-center rounded-xl border border-[#FFD592]/35 bg-[#FFD592]/15 px-2 min-h-[44px]">
            <select
              aria-label="Mobile stream resolution"
              value={selectedResolution}
              onChange={(e) => handleResolutionSwitch(e.target.value)}
              className="bg-transparent text-xs font-semibold text-[#FFD592] focus:outline-none cursor-pointer tabular-nums"
            >
              <option value="Auto" className="bg-[#1C1929] text-[#F3EFF8]">
                Auto
              </option>
              {streamSources.map((src) => (
                <option
                  key={src.label}
                  value={src.label}
                  className="bg-[#1C1929] text-[#F3EFF8]"
                >
                  {src.label === '2160p 4K' ? '4K' : src.label.split(' ')[0]}
                </option>
              ))}
            </select>
          </div>

          {media.trailerKey && hasPlayableFile && (
            <button
              type="button"
              onClick={() => {
                setStreamError(null);
                setPlaybackMode((m) => (m === 'stream' ? 'trailer' : 'stream'));
                wakeControls();
              }}
              className="min-h-[44px] px-2.5 sm:px-3 rounded-lg text-xs font-medium border border-white/15 bg-white/5 hover:bg-white/15 text-[#F3EFF8] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Film className="w-3.5 h-3.5 text-[#FFD592]" />
              <span className="hidden sm:inline">
                {isPlayingTrailer ? 'Switch to 4K/HD Stream' : 'Watch Trailer'}
              </span>
              <span className="sm:hidden">
                {isPlayingTrailer ? 'Stream' : 'Trailer'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setShowEndingOverlay(true);
              seekTo(duration);
            }}
            className="hidden md:inline-flex min-h-[44px] px-3 rounded-lg text-xs font-medium text-[#B9B2CE] hover:text-white border border-white/15 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            Mark finished
          </button>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close player"
            className="min-w-[44px] min-h-[44px] rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-[#F3EFF8] flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewport Stage */}
      <div
        className={`relative flex-1 flex items-center justify-center overflow-hidden ${
          isFullscreen ? 'w-screen h-screen p-0' : 'px-2 sm:px-4'
        }`}
        onClick={() => {
          if (settingsOpen) {
            setSettingsOpen(false);
            return;
          }
          if (isFullscreen && !controlsVisible) {
            wakeControls();
            return;
          }
          setShowTitleCard(false);
          if (!showEndingOverlay && !isPlayingTrailer) {
            setPlaying((p) => !p);
          }
          wakeControls();
        }}
      >
        <div
          className={`relative bg-black overflow-hidden transition-all ${
            isFullscreen
              ? 'w-full h-full max-w-none rounded-none border-0 shadow-none'
              : 'w-full max-w-6xl aspect-video rounded-xl border border-white/10 shadow-2xl'
          }`}
        >
          {videoSrc && !streamError ? (
            <video
              key={videoSrc}
              ref={videoRef}
              src={videoSrc}
              playsInline
              preload="metadata"
              className="w-full h-full object-contain bg-black"
              onWaiting={() => setBuffering(true)}
              onCanPlay={() => setBuffering(false)}
              onError={() => {
                setBuffering(false);
                setStreamError(
                  'Stream interrupted or format unsupported in browser. Try switching resolution or opening trailer.'
                );
              }}
              onLoadedMetadata={(e) => {
                setBuffering(false);
                const el = e.currentTarget;
                applyDolbyAtmosToVideo(el, atmosMode);
                const d = el.duration;
                if (d && Number.isFinite(d)) {
                  setDuration(d);
                  const targetResume = pendingSeekRef.current ?? currentTime;
                  pendingSeekRef.current = null;
                  if (targetResume > 0 && targetResume < d - 2) {
                    el.currentTime = targetResume;
                  }
                }
                if (playing) {
                  el.play().catch(() => {});
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                secondsPlayedRef.current += 0.25;
              }}
              onEnded={() => {
                setPlaying(false);
                setShowEndingOverlay(true);
                setControlsVisible(true);
              }}
            />
          ) : isPlayingTrailer && media.trailerKey ? (
            <iframe
              title={`${media.title} official TMDB trailer`}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                media.trailerKey
              )}?autoplay=1&rel=0`}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
          ) : isWebTorrentTarget && !streamError && !wtStats?.streamUrl ? (
            <div
              className="w-full h-full flex flex-col items-center justify-center bg-[#0E0C16] px-6 text-center gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              <Magnet className="w-9 h-9 text-[#FF9A5C] animate-pulse" />
              <div className="space-y-1 max-w-md">
                <p className="text-sm sm:text-base font-semibold text-[#F3EFF8]">
                  {wtStats?.fileName
                    ? `WebTorrent P2P Buffering: ${wtStats.fileName}`
                    : `Connecting WebTorrent Swarm · ${media.title}`}
                </p>
                <p className="text-xs text-[#B9B2CE]">
                  {wtStats?.message ||
                    'Connecting to WebRTC trackers and locating peers...'}
                </p>
              </div>
              <div className="w-full max-w-sm space-y-1.5">
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((wtStats?.progress ?? 0) * 100))}%`,
                      background: 'var(--iris)',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#FFD592] tabular-nums">
                  <span>{wtStats?.numPeers ?? 0} WebRTC peers</span>
                  <span>
                    {Math.round((wtStats?.progress ?? 0) * 100)}% ·{' '}
                    {formatBytesHuman(wtStats?.downloadSpeedBps ?? 0)}/s
                  </span>
                </div>
              </div>
              {media.trailerKey && (
                <button
                  type="button"
                  onClick={() => setPlaybackMode('trailer')}
                  className="mt-1 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] hover:bg-white/10"
                >
                  Watch Official Trailer while peers connect
                </button>
              )}
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              width={1280}
              height={720}
              className="w-full h-full object-cover"
            />
          )}

          {/* Stream Error Banner */}
          {streamError && (
            <div
              className="absolute top-16 left-4 right-4 z-30 rounded-lg border border-[#F2576C]/45 bg-[#0E0C16]/95 px-4 py-3 text-xs text-[#F3EFF8] flex flex-wrap items-center justify-between gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <span>{streamError}</span>
              <div className="flex items-center gap-2">
                {media.trailerKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setStreamError(null);
                      setPlaybackMode('trailer');
                    }}
                    className="px-3 py-1.5 rounded bg-[#FFD592] text-[#0E0C16] font-semibold"
                  >
                    Watch TMDB Trailer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStreamError(null)}
                  className="px-3 py-1.5 rounded bg-[#F3EFF8] text-[#0E0C16] font-semibold"
                >
                  Retry stream
                </button>
              </div>
            </div>
          )}

          {/* Opening Title Card */}
          {showTitleCard && !showEndingOverlay && !isPlayingTrailer && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 backdrop-blur-sm text-center px-6 sm:px-8 pointer-events-none">
              <span className="text-xs font-semibold tracking-wider text-[#FFD592]">
                {qualityDisplay} · {atmosProfile.badgeText}
              </span>
              <h3 className="mt-2 text-2xl sm:text-4xl md:text-5xl font-semibold text-[#F3EFF8]">
                {media.title}
              </h3>
              {episode && (
                <p className="mt-2 text-xs sm:text-sm text-[#B9B2CE]">
                  Season {episode.season}, Episode {episode.episode} · {episode.title}
                </p>
              )}
            </div>
          )}

          {/* Pause Screen Overlay */}
          {!playing && !showTitleCard && !showEndingOverlay && !isPlayingTrailer && (
            <div
              className={`absolute inset-0 z-20 flex flex-col justify-end bg-gradient-to-t from-[#0E0C16]/95 via-[#0E0C16]/50 to-transparent pointer-events-none ${
                isFullscreen ? 'p-6 sm:p-12 pb-32 sm:pb-36' : 'p-5 sm:p-10'
              }`}
            >
              <span className="text-xs font-medium text-[#FFD592] tabular-nums">
                Paused · {formatTimecode(currentTime)} · Remaining:{' '}
                {formatTimecode(Math.max(0, duration - currentTime))}
              </span>
              <h3 className="mt-1 text-xl sm:text-3xl md:text-4xl font-semibold text-[#F3EFF8]">
                {title}
              </h3>
              <p className="mt-1.5 max-w-2xl text-xs sm:text-sm text-[#B9B2CE] leading-relaxed line-clamp-2 sm:line-clamp-3">
                {plot}
              </p>
            </div>
          )}

          {/* Ending / Up Next Screen */}
          {showEndingOverlay && (
            <div
              className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0E0C16]/92 backdrop-blur-md p-6 sm:p-8 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-xs font-semibold text-[#FFD592]">
                Finished · Saved to watch history
              </span>
              <h3 className="mt-2 text-2xl sm:text-3xl font-semibold text-[#F3EFF8]">
                {nextEpisode
                  ? `Up next: S${nextEpisode.season} E${nextEpisode.episode} — ${nextEpisode.title}`
                  : media.title}
              </h3>
              {nextEpisode && (
                <p className="mt-2 max-w-lg text-xs sm:text-sm text-[#B9B2CE]">
                  {nextEpisode.plot}
                </p>
              )}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {nextEpisode && onPlayNextEpisode && (
                  <button
                    type="button"
                    onClick={() => {
                      commitProgress(true);
                      savedOnExitRef.current = false;
                      secondsPlayedRef.current = 0;
                      onPlayNextEpisode(nextEpisode);
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] font-semibold text-sm flex items-center gap-2 hover:bg-white transition-colors"
                  >
                    <SkipForward className="w-4 h-4" />
                    Play next episode
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowEndingOverlay(false);
                    seekTo(0);
                    setPlaying(true);
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] font-medium text-sm hover:bg-white/10 transition-colors"
                >
                  Replay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitProgress(true);
                    onClose();
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#B9B2CE] font-medium text-sm hover:text-white transition-colors"
                >
                  Back to library
                </button>
              </div>
            </div>
          )}

          {/* Subtitle Rendering Layer */}
          {activeSubtitleDisplay && !showEndingOverlay && !isPlayingTrailer && (
            <div
              className={`absolute inset-x-0 z-20 flex flex-col items-center gap-1 px-4 sm:px-6 text-center pointer-events-none transition-all duration-300 ${
                isFullscreen && controlsVisible
                  ? 'bottom-28 sm:bottom-32'
                  : 'bottom-6 sm:bottom-8'
              }`}
            >
              {activeSubtitleDisplay.original && (
                <span className="text-xs sm:text-base font-medium text-[#F3EFF8]/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                  {activeSubtitleDisplay.original}
                </span>
              )}
              <span
                lang={activeSubtitleDisplay.langCode}
                className="text-base sm:text-xl md:text-2xl font-semibold text-[#F3EFF8] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]"
              >
                {activeSubtitleDisplay.translated}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Upward Mobile / Quick Audio & Subtitles Settings Popover */}
      {settingsOpen && (
        <div
          className="absolute bottom-24 right-3 sm:right-6 z-40 w-[min(92vw,340px)] rounded-2xl border border-white/15 bg-[#161322]/95 backdrop-blur-xl p-4 shadow-2xl space-y-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="text-xs font-semibold text-[#F3EFF8]">
              Stream, Dolby Atmos &amp; Captions
            </span>
            <button
              type="button"
              aria-label="Close settings"
              onClick={() => setSettingsOpen(false)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#B9B2CE] hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile Quick Resolution Buttons */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#B9B2CE]">
              Stream Resolution
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {['Auto', ...streamSources.map((s) => s.label)].map((label) => {
                const active = selectedResolution === label;
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleResolutionSwitch(label)}
                    className={`min-h-[38px] px-2.5 rounded-lg text-xs font-semibold border text-left transition-colors ${
                      active
                        ? 'bg-[#FFD592] text-[#0E0C16] border-[#FFD592]'
                        : 'bg-white/5 text-[#F3EFF8] border-white/10 hover:border-white/25'
                    }`}
                  >
                    {label === 'Auto' ? `Auto (${autoResolvedLabel.split(' ')[0]})` : label}
                  </button>
                );
              })}
            </div>
          </div>

          {isWebTorrentTarget &&
            wtStats &&
            wtStats.files.filter((f) => f.isVideo).length > 1 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#B9B2CE]">
                  Torrent Video Files ({wtStats.files.filter((f) => f.isVideo).length})
                </span>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {wtStats.files
                    .filter((f) => f.isVideo)
                    .map((f) => {
                      const active = wtStats.selectedFileIndex === f.index;
                      return (
                        <button
                          key={f.index}
                          type="button"
                          onClick={() => wtHandleRef.current?.selectFile(f.index)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] text-left truncate border transition-colors ${
                            active
                              ? 'bg-[#FF9A5C]/20 text-[#FFD592] border-[#FF9A5C]/50'
                              : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                          }`}
                        >
                          {f.name} ({formatBytesHuman(f.length)})
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

          {/* Dolby Atmos Mode Picker */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#B9B2CE]">
              Dolby Atmos Spatial Audio
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['cinema', 'night', 'off'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={atmosMode === m}
                  onClick={() => setAtmosMode(m)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold border capitalize transition-colors ${
                    atmosMode === m
                      ? 'bg-[#FF9A5C] text-[#0E0C16] border-[#FF9A5C]'
                      : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                  }`}
                >
                  {m === 'off' ? 'Stereo' : `Atmos ${m}`}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#B9B2CE]/80">
              {atmosProfile.description}
            </p>
          </div>

          {/* Captions & Speed */}
          <div className="space-y-2.5 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#B9B2CE]">Subtitles</span>
              <select
                aria-label="Subtitle track"
                value={selectedSubId}
                onChange={(e) => setSelectedSubId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0E0C16] border border-white/15 text-xs text-[#F3EFF8]"
              >
                <option value="off">Subtitles off</option>
                {BUILTIN_SUBTITLE_TRACKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.language}
                  </option>
                ))}
                {customSubTrack && (
                  <option value="custom">{customSubTrack.name}</option>
                )}
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#B9B2CE]">Playback speed</span>
              <select
                aria-label="Mobile playback speed"
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-[#0E0C16] border border-white/15 text-xs text-[#F3EFF8] tabular-nums"
              >
                <option value={0.75}>0.75x</option>
                <option value={1}>1.0x</option>
                <option value={1.25}>1.25x</option>
                <option value={1.5}>1.5x</option>
              </select>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                aria-pressed={dualSubtitles}
                onClick={onToggleDualSubtitles}
                className={`flex-1 min-h-[38px] px-3 rounded-lg text-xs font-medium border ${
                  dualSubtitles
                    ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                    : 'bg-white/5 text-[#B9B2CE] border-white/10'
                }`}
              >
                Dual captions
              </button>
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="flex-1 min-h-[38px] px-3 rounded-lg text-xs font-medium border border-white/15 bg-white/5 text-[#F3EFF8] flex items-center justify-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Load .SRT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Seek & Controls HUD (Auto-hides cleanly while watching in Fullscreen) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          isFullscreen
            ? 'absolute bottom-0 inset-x-0 z-30'
            : 'relative z-30'
        } px-3 sm:px-6 pb-3 sm:pb-5 pt-3 bg-gradient-to-t from-black/95 via-black/75 to-transparent transition-all duration-300 ${
          isFullscreen && !controlsVisible
            ? 'opacity-0 translate-y-3 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div className={isFullscreen ? 'w-full mx-auto' : 'max-w-6xl mx-auto'}>
          {/* Interactive Timeline Scrub Bar */}
          {!isPlayingTrailer && (
            <div
              className="relative py-2.5 cursor-pointer group"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.min(
                  100,
                  Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)
                );
                setHoverPercent(pct);
              }}
              onMouseLeave={() => setHoverPercent(null)}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.min(
                  1,
                  Math.max(0, (e.clientX - rect.left) / rect.width)
                );
                seekTo(pct * duration);
              }}
            >
              {hoverPercent !== null && hoverSeconds !== null && (
                <div
                  className={`hidden sm:flex absolute bottom-8 -translate-x-1/2 w-40 aspect-video rounded-lg border-2 border-[#F3EFF8] overflow-hidden shadow-xl pointer-events-none flex-col justify-end p-2 ${artClass}`}
                  style={{ left: `${Math.min(92, Math.max(8, hoverPercent))}%` }}
                >
                  <span className="text-[11px] font-semibold text-[#F3EFF8] bg-black/70 px-1.5 py-0.5 rounded w-fit tabular-nums">
                    {formatTimecode(hoverSeconds)}
                  </span>
                </div>
              )}

              <div className="relative h-1.5 sm:h-2 rounded-full bg-white/20 overflow-visible group-hover:h-2.5 transition-all">
                <div
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{
                    width: `${progressPct}%`,
                    background: 'var(--iris)',
                  }}
                />
                {chapters.map((ch) => {
                  const leftPct = (ch.atSeconds / duration) * 100;
                  return (
                    <span
                      key={ch.title}
                      title={ch.title}
                      className="absolute top-0 bottom-0 w-0.5 bg-[#07060B]/80"
                      style={{ left: `${leftPct}%` }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Main Responsive Controls Bar */}
          <div className="mt-1 flex items-center justify-between gap-2">
            {/* Left Transport Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={() => {
                  setShowTitleCard(false);
                  setPlaying((p) => !p);
                  wakeControls();
                }}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[#F3EFF8] text-[#0E0C16] flex items-center justify-center hover:bg-white transition-colors shrink-0"
              >
                {playing ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>

              <button
                type="button"
                aria-label="Rewind 10 seconds"
                onClick={() => seekTo(currentTime - 10)}
                className="min-w-[44px] min-h-[44px] rounded-xl border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10 shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label="Forward 10 seconds"
                onClick={() => seekTo(currentTime + 10)}
                className="min-w-[44px] min-h-[44px] rounded-xl border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10 shrink-0"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label={muted ? 'Unmute' : 'Mute'}
                onClick={() => setMuted((m) => !m)}
                className="hidden sm:flex min-w-[44px] min-h-[44px] rounded-xl border border-white/10 bg-white/5 text-[#F3EFF8] items-center justify-center hover:bg-white/10 shrink-0"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setMuted(v === 0);
                }}
                className="w-20 accent-[#FF9A5C] cursor-pointer hidden md:block"
              />

              <span className="ml-1 text-[11px] sm:text-xs text-[#B9B2CE] tabular-nums truncate">
                {formatTimecode(currentTime)}
                <span className="hidden xs:inline"> / {formatTimecode(duration)}</span>
              </span>
            </div>

            {/* Right Quality, Dolby Atmos, Audio/Subtitles & Fullscreen Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Resolution Selector (Inline on >=640px; Top bar + Drawer on mobile) */}
              <div className="hidden sm:flex items-center gap-1 rounded-xl border border-[#FFD592]/35 bg-[#FFD592]/12 px-2.5 min-h-[44px]">
                <select
                  aria-label="Stream resolution"
                  value={selectedResolution}
                  onChange={(e) => handleResolutionSwitch(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-[#FFD592] focus:outline-none cursor-pointer tabular-nums"
                >
                  <option value="Auto" className="bg-[#1C1929] text-[#F3EFF8]">
                    Auto ({autoResolvedLabel.split(' ')[0]})
                  </option>
                  {streamSources.map((src) => (
                    <option
                      key={src.label}
                      value={src.label}
                      className="bg-[#1C1929] text-[#F3EFF8]"
                    >
                      {src.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Dolby Atmos Spatial Audio Interactive Toggle */}
              <button
                type="button"
                aria-pressed={isAtmosActive(atmosMode)}
                aria-label={`Dolby Atmos audio: ${atmosProfile.badgeText}`}
                onClick={() => {
                  setAtmosMode((prev) => nextAtmosMode(prev));
                  wakeControls();
                }}
                className={`min-w-[44px] min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold border transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  isAtmosActive(atmosMode)
                    ? 'bg-[#FF9A5C]/20 text-[#FFD592] border-[#FF9A5C]/50 hover:bg-[#FF9A5C]/30'
                    : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                }`}
              >
                <AudioLines className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {atmosMode === 'off' ? 'Stereo' : `Dolby Atmos · ${atmosMode === 'cinema' ? 'Cinema' : 'Night'}`}
                </span>
              </button>

              {/* Desktop Inline Subtitles, Dual Captions, Upload, Speed */}
              <div className="hidden lg:flex items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 min-h-[44px]">
                  <Captions className="w-4 h-4 text-[#FFD592]" />
                  <select
                    aria-label="Subtitle language"
                    value={selectedSubId}
                    onChange={(e) => setSelectedSubId(e.target.value)}
                    className="bg-transparent text-xs font-medium text-[#F3EFF8] focus:outline-none cursor-pointer"
                  >
                    <option value="off" className="bg-[#1C1929]">
                      Subtitles off
                    </option>
                    {BUILTIN_SUBTITLE_TRACKS.map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#1C1929]">
                        {t.language}
                      </option>
                    ))}
                    {customSubTrack && (
                      <option value="custom" className="bg-[#1C1929]">
                        {customSubTrack.name}
                      </option>
                    )}
                  </select>
                </div>

                <button
                  type="button"
                  aria-pressed={dualSubtitles}
                  onClick={onToggleDualSubtitles}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                    dualSubtitles
                      ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                      : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                  }`}
                >
                  Dual captions
                </button>

                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className="min-h-[44px] px-3 rounded-xl text-xs font-medium border border-white/10 bg-white/5 text-[#B9B2CE] hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  .SRT/.VTT
                </button>

                <select
                  aria-label="Playback speed"
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value))}
                  className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium border border-white/10 bg-[#1C1929] text-[#F3EFF8] tabular-nums cursor-pointer"
                >
                  <option value={0.75}>0.75x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                </select>
              </div>

              {/* Hidden file input shared by desktop & mobile */}
              <input
                ref={subInputRef}
                type="file"
                accept=".srt,.vtt"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleSubtitleUpload(file);
                }}
              />

              {/* Compact Mobile/Tablet Settings Drawer Toggle */}
              <button
                type="button"
                aria-label="Player quality, Atmos and subtitles settings"
                aria-expanded={settingsOpen}
                onClick={() => {
                  setSettingsOpen((o) => !o);
                  wakeControls();
                }}
                className={`lg:hidden min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                  settingsOpen
                    ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                    : 'border-white/10 bg-white/5 text-[#F3EFF8] hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {/* True Fullscreen Button */}
              <button
                type="button"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                aria-pressed={isFullscreen}
                onClick={toggleFullscreen}
                className="min-w-[44px] min-h-[44px] rounded-xl border border-white/15 bg-white/10 text-[#F3EFF8] flex items-center justify-center hover:bg-white/20 shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
