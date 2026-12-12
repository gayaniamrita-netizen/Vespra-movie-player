import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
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
  ChapterMark,
  EpisodeItem,
  MediaItem,
  selectStreamByResolution,
} from '../../utils/libraryEngine';
import { formatTimecode } from '../../utils/scrollMath';
import { findActiveCue, parseSubtitles, SubtitleCue } from '../../utils/subtitleParser';

export interface ActivePlaybackTarget {
  media: MediaItem;
  episode?: EpisodeItem;
  startAtSeconds?: number;
  preferredResolution?: string;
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
    () => episode?.streamSources ?? media.streamSources ?? [],
    [episode?.streamSources, media.streamSources]
  );

  const [selectedResolution, setSelectedResolution] = useState<string>(
    target.preferredResolution || 'Auto'
  );
  const [streamError, setStreamError] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);

  const activeStream = useMemo(
    () => selectStreamByResolution(streamSources, selectedResolution),
    [selectedResolution, streamSources]
  );

  const videoSrc = useMemo(() => {
    if (localFileUrl) return localFileUrl;
    if (activeStream) {
      return `/api/download/stream?url=${encodeURIComponent(activeStream.url)}`;
    }
    return undefined;
  }, [activeStream, localFileUrl]);

  const qualityDisplay = activeStream
    ? `${activeStream.label}${activeStream.bitrateMbps ? ` · ${activeStream.bitrateMbps} Mbps` : ''}`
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
  const [volume, setVolume] = useState(0.8);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [selectedSubId, setSelectedSubId] = useState<string>('si');
  const [customSubTrack, setCustomSubTrack] = useState<{
    name: string;
    cues: SubtitleCue[];
  } | null>(null);
  const [hoverPercent, setHoverPercent] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showEndingOverlay, setShowEndingOverlay] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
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
    const id = window.setTimeout(() => setShowTitleCard(false), 2000);
    return () => window.clearTimeout(id);
  }, [media.id, episode?.id]);

  // Sync HTMLVideoElement play/pause/volume/speed
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoSrc) return;
    vid.volume = muted ? 0 : volume;
    vid.playbackRate = playbackRate;
    if (playing) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [playing, muted, volume, playbackRate, videoSrc]);

  // Procedural cinema canvas loop when item has no external/local video stream
  useEffect(() => {
    if (videoSrc) return;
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

      const orb2X = w * (0.7 + Math.cos(t * 0.6) * 0.15);
      const orb2Y = h * (0.62 + Math.sin(t * 0.5) * 0.12);
      const rad2 = ctx.createRadialGradient(orb2X, orb2Y, 10, orb2X, orb2Y, w * 0.36);
      rad2.addColorStop(0, 'rgba(72, 146, 178, 0.24)');
      rad2.addColorStop(1, 'rgba(14, 12, 22, 0)');
      ctx.fillStyle = rad2;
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
  }, [duration, playbackRate, playing, showEndingOverlay, videoSrc]);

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
    },
    [duration]
  );

  const handleResolutionSwitch = (nextResolution: string) => {
    pendingSeekRef.current = currentTime;
    setStreamError(null);
    setSelectedResolution(nextResolution);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTime, handleClose, seekTo]);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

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

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Vespera player: ${title}`}
      className="fixed inset-0 z-50 bg-[#07060B] flex flex-col justify-between select-none"
    >
      {/* Top Player Bar */}
      <div className="relative z-20 flex items-center justify-between gap-4 px-6 py-4 bg-gradient-to-b from-black/85 via-black/45 to-transparent">
        <div className="min-w-0">
          <p className="text-xs text-[#FFD592] font-medium tabular-nums">
            {qualityDisplay} · {activeStream?.format ?? media.codec} · {media.audio}
            {buffering ? ' · Buffering...' : ''}
          </p>
          <h2 className="text-lg font-semibold text-[#F3EFF8] truncate">
            {title}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setShowEndingOverlay(true);
              seekTo(duration);
            }}
            className="px-3 py-2 rounded-lg text-xs font-medium text-[#B9B2CE] hover:text-white border border-white/15 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            Mark finished
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close player"
            className="w-10 h-10 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-[#F3EFF8] flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div
        className="relative flex-1 flex items-center justify-center overflow-hidden px-4"
        onClick={() => {
          setShowTitleCard(false);
          if (!showEndingOverlay) setPlaying((p) => !p);
        }}
      >
        <div className="relative w-full max-w-6xl aspect-video rounded-xl overflow-hidden bg-black border border-white/10 shadow-2xl">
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
                  'Stream interrupted or format unsupported in browser. Try switching resolution or downloading directly.'
                );
              }}
              onLoadedMetadata={(e) => {
                setBuffering(false);
                const d = e.currentTarget.duration;
                if (d && Number.isFinite(d)) {
                  setDuration(d);
                  const targetResume = pendingSeekRef.current ?? currentTime;
                  pendingSeekRef.current = null;
                  if (targetResume > 0 && targetResume < d - 2) {
                    e.currentTarget.currentTime = targetResume;
                  }
                }
                if (playing) {
                  e.currentTarget.play().catch(() => {});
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
              }}
            />
          ) : media.trailerKey ? (
            <iframe
              title={`${media.title} official TMDB trailer`}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                media.trailerKey
              )}?autoplay=1&rel=0`}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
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
              className="absolute top-4 left-4 right-4 z-30 rounded-lg border border-[#F2576C]/45 bg-[#0E0C16]/90 px-4 py-3 text-xs text-[#F3EFF8] flex flex-wrap items-center justify-between gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <span>{streamError}</span>
              <button
                type="button"
                onClick={() => setStreamError(null)}
                className="px-3 py-1 rounded bg-[#F3EFF8] text-[#0E0C16] font-semibold"
              >
                Retry stream
              </button>
            </div>
          )}

          {/* Opening Title Card */}
          {showTitleCard && !showEndingOverlay && (Boolean(videoSrc) || !media.trailerKey) && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 backdrop-blur-sm text-center px-8">
              <span className="text-xs font-semibold tracking-wider text-[#FFD592]">
                {qualityDisplay}
              </span>
              <h3 className="mt-2 text-4xl md:text-5xl font-semibold text-[#F3EFF8]">
                {media.title}
              </h3>
              {episode && (
                <p className="mt-2 text-sm text-[#B9B2CE]">
                  Season {episode.season}, Episode {episode.episode} · {episode.title}
                </p>
              )}
            </div>
          )}

          {/* Pause Screen Overlay */}
          {!playing && !showTitleCard && !showEndingOverlay && (Boolean(videoSrc) || !media.trailerKey) && (
            <div className="absolute inset-0 z-20 flex flex-col justify-end p-8 md:p-12 bg-gradient-to-t from-[#0E0C16]/95 via-[#0E0C16]/55 to-transparent">
              <span className="text-xs font-medium text-[#FFD592] tabular-nums">
                Paused · {formatTimecode(currentTime)} · Remaining:{' '}
                {formatTimecode(Math.max(0, duration - currentTime))}
              </span>
              <h3 className="mt-1 text-2xl md:text-4xl font-semibold text-[#F3EFF8]">
                {title}
              </h3>
              <p className="mt-2 max-w-2xl text-sm text-[#B9B2CE] leading-relaxed">
                {plot}
              </p>
            </div>
          )}

          {/* Ending / Up Next Screen */}
          {showEndingOverlay && (
            <div
              className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0E0C16]/92 backdrop-blur-md p-8 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-xs font-semibold text-[#FFD592]">
                Finished · Saved to watch history
              </span>
              <h3 className="mt-2 text-3xl font-semibold text-[#F3EFF8]">
                {nextEpisode
                  ? `Up next: S${nextEpisode.season} E${nextEpisode.episode} — ${nextEpisode.title}`
                  : media.title}
              </h3>
              {nextEpisode && (
                <p className="mt-2 max-w-lg text-sm text-[#B9B2CE]">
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
                    className="px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] font-semibold text-sm flex items-center gap-2 hover:bg-white transition-colors"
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
                  className="px-5 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] font-medium text-sm hover:bg-white/10 transition-colors"
                >
                  Replay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitProgress(true);
                    onClose();
                  }}
                  className="px-5 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#B9B2CE] font-medium text-sm hover:text-white transition-colors"
                >
                  Back to library
                </button>
              </div>
            </div>
          )}

          {/* Subtitle Rendering Layer */}
          {activeSubtitleDisplay && !showEndingOverlay && (
            <div className="absolute inset-x-0 bottom-6 z-20 flex flex-col items-center gap-1 px-6 text-center pointer-events-none">
              {activeSubtitleDisplay.original && (
                <span className="text-sm md:text-base font-medium text-[#F3EFF8]/80 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                  {activeSubtitleDisplay.original}
                </span>
              )}
              <span
                lang={activeSubtitleDisplay.langCode}
                className="text-lg md:text-2xl font-semibold text-[#F3EFF8] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]"
              >
                {activeSubtitleDisplay.translated}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Seek & Controls HUD */}
      <div className="relative z-20 px-6 pb-5 pt-3 bg-gradient-to-t from-black/90 via-black/65 to-transparent">
        <div className="max-w-6xl mx-auto">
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
                className={`absolute bottom-8 -translate-x-1/2 w-40 aspect-video rounded-lg border-2 border-[#F3EFF8] overflow-hidden shadow-xl pointer-events-none flex flex-col justify-end p-2 ${artClass}`}
                style={{ left: `${Math.min(92, Math.max(8, hoverPercent))}%` }}
              >
                <span className="text-[11px] font-semibold text-[#F3EFF8] bg-black/70 px-1.5 py-0.5 rounded w-fit tabular-nums">
                  {formatTimecode(hoverSeconds)}
                </span>
              </div>
            )}

            <div className="relative h-1.5 rounded-full bg-white/20 overflow-visible">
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

          <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={() => {
                  setShowTitleCard(false);
                  setPlaying((p) => !p);
                }}
                className="w-10 h-10 rounded-lg bg-[#F3EFF8] text-[#0E0C16] flex items-center justify-center hover:bg-white transition-colors"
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
                className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label="Forward 10 seconds"
                onClick={() => seekTo(currentTime + 10)}
                className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label={muted ? 'Unmute' : 'Mute'}
                onClick={() => setMuted((m) => !m)}
                className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10"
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
                className="w-20 accent-[#FF9A5C] cursor-pointer hidden sm:block"
              />

              <span className="ml-2 text-xs text-[#B9B2CE] tabular-nums">
                {formatTimecode(currentTime)} / {formatTimecode(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {streamSources.length > 0 && (
                <div className="flex items-center gap-1.5 rounded-lg border border-[#FFD592]/30 bg-[#FFD592]/10 px-2.5 py-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#FFD592]" />
                  <select
                    aria-label="Stream resolution"
                    value={selectedResolution}
                    onChange={(e) => handleResolutionSwitch(e.target.value)}
                    className="bg-transparent text-xs font-semibold text-[#FFD592] focus:outline-none cursor-pointer tabular-nums"
                  >
                    <option value="Auto" className="bg-[#1C1929] text-[#F3EFF8]">
                      Auto ({selectStreamByResolution(streamSources, 'Auto')?.label})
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
              )}

              <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">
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
                className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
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
                className="px-3 py-2 rounded-lg text-xs font-medium border border-white/10 bg-white/5 text-[#B9B2CE] hover:text-white flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Load .SRT / .VTT
              </button>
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

              <select
                aria-label="Playback speed"
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
                className="px-2.5 py-2 rounded-lg text-xs font-medium border border-white/10 bg-[#1C1929] text-[#F3EFF8] tabular-nums cursor-pointer"
              >
                <option value={0.75}>0.75x</option>
                <option value={1}>1.0x</option>
                <option value={1.25}>1.25x</option>
                <option value={1.5}>1.5x</option>
              </select>

              <button
                type="button"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                onClick={toggleFullscreen}
                className="w-10 h-10 rounded-lg border border-white/10 bg-white/5 text-[#F3EFF8] flex items-center justify-center hover:bg-white/10"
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
