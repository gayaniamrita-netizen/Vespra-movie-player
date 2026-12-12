import { Check, Play, RotateCcw, X } from 'lucide-react';
import {
  MediaItem,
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
      streamSources?: StreamSource[];
      torrentInfo?: TorrentInfo;
      archiveIdentifier?: string;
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
          {media.posterUrl && (
            <img
              src={media.posterUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35 blur-sm scale-105"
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
              {media.year} · {Math.round(media.durationSeconds / 60)} min ·{' '}
              {media.quality} · ★ {media.rating.toFixed(1)}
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
            <p className="text-xs text-[#B9B2CE]/80">
              Directed by {media.directorOrCreator} · {media.genres.join(' · ')} ·{' '}
              {media.codec} · {media.audio}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(media)}
              className="px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              {media.progressSeconds > 0 && pct < 98
                ? `Resume (${formatTimecode(media.progressSeconds)})`
                : 'Play film'}
            </button>

            {media.progressSeconds > 0 && pct < 98 && (
              <button
                type="button"
                onClick={() => onPlay(media, 0)}
                className="px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-sm font-medium flex items-center gap-2 hover:bg-white/10"
              >
                <RotateCcw className="w-4 h-4" />
                Start over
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
