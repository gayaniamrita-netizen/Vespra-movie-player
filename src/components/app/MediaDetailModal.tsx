import { useEffect, useState } from 'react';
import { AudioLines, Check, Film, Play, RotateCcw, X } from 'lucide-react';
import {
  EpisodeItem,
  MediaItem,
  STANDARD_STREAM_RESOLUTIONS,
  StreamSource,
  TorrentInfo,
} from '../../utils/libraryEngine';
import { formatTimecode } from '../../utils/scrollMath';
import { TorrentAndDownloadSection } from './TorrentAndDownloadSection';

interface MediaDetailModalProps {
  media: MediaItem;
  onPlay: (
    media: MediaItem,
    startAtSeconds?: number,
    preferredResolution?: string
  ) => void;
  onToggleWatched: (mediaId: string) => void;
  onAttachMetadata?: (
    mediaId: string,
    patch: {
      posterUrl?: string;
      backdropImage?: string;
      streamSources?: StreamSource[];
      torrentInfo?: TorrentInfo;
      archiveIdentifier?: string;
      tmdbId?: number;
      trailerKey?: string;
      directorOrCreator?: string;
      durationSeconds?: number;
      episodes?: EpisodeItem[];
      genres?: string[];
      rating?: number;
      synopsis?: string;
    }
  ) => void;
  onClose: () => void;
}

export function MediaDetailModal({
  media,
  onPlay,
  onToggleWatched,
  onAttachMetadata,
  onClose,
}: MediaDetailModalProps) {
  const [showTrailer, setShowTrailer] = useState(false);
  const [selectedResolution, setSelectedResolution] = useState<string>('Auto');

  useEffect(() => {
    setShowTrailer(false);
    setSelectedResolution('Auto');
  }, [media.id]);

  useEffect(() => {
    if (
      !media.tmdbId ||
      !onAttachMetadata ||
      (media.trailerKey && media.directorOrCreator !== 'TMDB Catalog')
    ) {
      return;
    }
    let cancelled = false;
    fetch(`/api/tmdb/details?id=${media.tmdbId}&kind=${media.kind}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || cancelled) return;
        onAttachMetadata(media.id, {
          posterUrl: data.posterUrl,
          backdropImage: data.backdropImage,
          trailerKey: data.trailerKey,
          directorOrCreator: data.directorOrCreator,
          durationSeconds: data.durationSeconds,
          genres: data.genres,
          rating: data.rating,
          synopsis: data.synopsis,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [media.directorOrCreator, media.id, media.kind, media.tmdbId, media.trailerKey, onAttachMetadata]);

  const pct =
    media.durationSeconds > 0
      ? Math.round((media.progressSeconds / media.durationSeconds) * 100)
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={media.title}
      className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl my-6 rounded-2xl bg-[#161322] border border-white/10 overflow-hidden shadow-2xl">
        {/* Top Atmospheric Strip */}
        <div className={`relative min-h-[12rem] p-6 flex items-end gap-5 ${media.artClass}`}>
          {((media.backdropImage?.startsWith('https://')
            ? media.backdropImage
            : undefined) || media.posterUrl) && (
            <img
              src={
                (media.backdropImage?.startsWith('https://')
                  ? media.backdropImage
                  : undefined) || media.posterUrl
              }
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-cover ${
                media.backdropImage?.startsWith('https://')
                  ? 'opacity-45'
                  : 'opacity-35 blur-sm scale-105'
              }`}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#161322] via-[#161322]/65 to-transparent" />

          <button
            type="button"
            aria-label="Close details"
            onClick={onClose}
            className="absolute top-4 right-4 z-10 w-9 h-9 rounded-lg border border-white/15 bg-[#0E0C16]/75 text-[#F3EFF8] flex items-center justify-center hover:bg-[#0E0C16]"
          >
            <X className="w-4 h-4" />
          </button>

          {media.posterUrl && (
            <img
              src={media.posterUrl}
              alt={`${media.title} poster`}
              referrerPolicy="no-referrer"
              className="relative z-10 w-24 sm:w-28 aspect-[2/3] object-cover rounded-lg border border-white/15 shadow-lg shrink-0"
            />
          )}

          <div className="relative z-10 min-w-0">
            <p className="text-xs font-medium text-[#FFD592] tabular-nums">
              {media.isUpcoming
                ? `Upcoming · Release ${media.releaseDate ?? media.year}`
                : media.year}{' '}
              · {Math.round(media.durationSeconds / 60)} min · {media.quality}
              {media.rating > 0 ? ` · ★ ${media.rating.toFixed(1)}` : ''}
            </p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-semibold text-[#F3EFF8]">
              {media.title}
            </h2>
          </div>
        </div>

        <div className="p-6 space-y-6 max-h-[72vh] overflow-y-auto">
          <div className="space-y-2">
            <p className="text-sm text-[#B9B2CE] leading-relaxed">
              {media.synopsis}
            </p>
            <p className="text-xs text-[#B9B2CE]/80 inline-flex flex-wrap items-center gap-1.5">
              <span>Directed by {media.directorOrCreator} · {media.genres.join(' · ')} · {media.codec}</span>
              <span className="inline-flex items-center gap-1 text-[#FFD592]">
                · <AudioLines className="w-3.5 h-3.5 text-[#FF9A5C]" /> Dolby Atmos
              </span>
            </p>
          </div>

          {/* Stream Quality Picker (Auto / 4K / 1080p / 720p) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#B9B2CE]">
              Stream quality:
            </span>
            {STANDARD_STREAM_RESOLUTIONS.map((resLabel) => {
              const active = selectedResolution === resLabel;
              const shortLabel =
                resLabel === '2160p 4K' ? '4K (2160p)' : resLabel;
              return (
                <button
                  key={resLabel}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedResolution(resLabel)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FFD592] text-[#0E0C16] border-[#FFD592]'
                      : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                  }`}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(media, undefined, selectedResolution)}
              className="px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              {media.progressSeconds > 0 && pct < 98
                ? `Resume (${formatTimecode(media.progressSeconds)})`
                : `Play ${
                    selectedResolution === 'Auto'
                      ? 'film'
                      : selectedResolution.split(' ')[0]
                  }`}
            </button>

            {media.progressSeconds > 0 && pct < 98 && (
              <button
                type="button"
                onClick={() => onPlay(media, 0, selectedResolution)}
                className="px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-sm font-medium flex items-center gap-2 hover:bg-white/10"
              >
                <RotateCcw className="w-4 h-4" />
                Start over
              </button>
            )}

            {media.trailerKey && (
              <button
                type="button"
                aria-pressed={showTrailer}
                onClick={() => setShowTrailer((v) => !v)}
                className={`px-4 py-2.5 rounded-lg border text-sm font-medium flex items-center gap-2 transition-colors ${
                  showTrailer
                    ? 'border-[#FFD592] bg-[#FFD592]/15 text-[#FFD592]'
                    : 'border-white/15 bg-white/5 text-[#F3EFF8] hover:bg-white/10'
                }`}
              >
                <Film className="w-4 h-4" />
                {showTrailer ? 'Hide trailer' : 'Watch trailer'}
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleWatched(media.id)}
              className="px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#B9B2CE] hover:text-[#F3EFF8] text-sm font-medium flex items-center gap-2"
            >
              <Check className="w-4 h-4" />
              {media.watched ? 'Mark unwatched' : 'Mark watched'}
            </button>
          </div>

          {showTrailer && media.trailerKey && (
            <div className="aspect-video w-full rounded-xl overflow-hidden border border-white/15 bg-black">
              <iframe
                title={`${media.title} official trailer`}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                  media.trailerKey
                )}?autoplay=1&rel=0`}
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0"
              />
            </div>
          )}

          <TorrentAndDownloadSection
            media={media}
            onPlayResolution={(m, resLabel) => onPlay(m, undefined, resLabel)}
            onAttachMetadata={onAttachMetadata}
          />

          {media.chapters.length > 0 && (
            <div className="border-t border-white/10 pt-4">
              <h3 className="text-xs font-semibold text-[#B9B2CE] mb-3">
                Jump to chapter
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {media.chapters.map((ch) => (
                  <button
                    key={ch.title}
                    type="button"
                    onClick={() => onPlay(media, ch.atSeconds)}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border border-white/10 bg-[#0E0C16]/60 hover:border-[#FFD592]/45 text-left transition-colors"
                  >
                    <span className="text-xs font-medium text-[#F3EFF8]">
                      {ch.title}
                    </span>
                    <span className="text-xs text-[#B9B2CE] tabular-nums">
                      {formatTimecode(ch.atSeconds)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
