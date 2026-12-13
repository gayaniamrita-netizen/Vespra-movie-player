import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, AudioLines, CheckCircle2, Film, Play } from 'lucide-react';
import {
  EpisodeItem,
  MediaItem,
  STANDARD_STREAM_RESOLUTIONS,
  StreamSource,
  TorrentInfo,
} from '../../utils/libraryEngine';
import { formatTimecode } from '../../utils/scrollMath';
import { PosterArt } from './PosterArt';
import { TorrentAndDownloadSection } from './TorrentAndDownloadSection';

interface ShowDetailViewProps {
  show: MediaItem;
  onBack: () => void;
  onPlayEpisode: (
    show: MediaItem,
    episode: EpisodeItem,
    preferredResolution?: string
  ) => void;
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
}

export function ShowDetailView({
  show,
  onBack,
  onPlayEpisode,
  onAttachMetadata,
}: ShowDetailViewProps) {
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [selectedResolution, setSelectedResolution] = useState<string>('Auto');

  useEffect(() => {
    setShowTrailer(false);
  }, [show.id]);

  useEffect(() => {
    if (
      !show.tmdbId ||
      !onAttachMetadata ||
      (show.episodes && show.episodes.length > 0 && show.trailerKey)
    ) {
      return;
    }
    let cancelled = false;
    setLoadingEpisodes(true);
    fetch(`/api/tmdb/details?id=${show.tmdbId}&kind=series`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || cancelled) return;
        onAttachMetadata(show.id, {
          posterUrl: data.posterUrl,
          backdropImage: data.backdropImage,
          trailerKey: data.trailerKey,
          directorOrCreator: data.directorOrCreator,
          durationSeconds: data.durationSeconds,
          genres: data.genres,
          rating: data.rating,
          synopsis: data.synopsis,
          episodes:
            !show.episodes || show.episodes.length === 0
              ? data.episodes
              : undefined,
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingEpisodes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onAttachMetadata, show.episodes, show.id, show.tmdbId, show.trailerKey]);

  const episodes = show.episodes ?? [];
  const seasons = useMemo(
    () => Array.from(new Set(episodes.map((e) => e.season))).sort((a, b) => a - b),
    [episodes]
  );

  const [selectedSeason, setSelectedSeason] = useState<number>(seasons[0] ?? 1);

  useEffect(() => {
    if (seasons.length > 0 && !seasons.includes(selectedSeason)) {
      setSelectedSeason(seasons[0]);
    }
  }, [seasons, selectedSeason]);

  const seasonEpisodes = useMemo(
    () => episodes.filter((e) => e.season === selectedSeason),
    [episodes, selectedSeason]
  );

  const nextToPlay = episodes.find((e) => !e.watched) ?? episodes[0];

  return (
    <div className="space-y-8 pb-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#B9B2CE] hover:text-[#F3EFF8] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to TV Shows
      </button>

      {/* Banner Header */}
      <div
        className={`relative overflow-hidden rounded-2xl border border-white/10 ${show.artClass}`}
      >
        {(show.backdropImage || show.posterUrl) && (
          <img
            src={show.backdropImage || show.posterUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(55% 80% at 85% 30%, rgba(255, 213, 146, 0.18), transparent 70%), linear-gradient(90deg, rgba(14,12,22,0.95) 0%, rgba(14,12,22,0.74) 55%, rgba(14,12,22,0.34) 100%)',
          }}
        />
        <div className="relative z-10 p-6 sm:p-10 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#FFD592] tabular-nums">
              {show.isUpcoming
                ? `Upcoming · Premiere ${show.releaseDate ?? show.year}`
                : show.year}{' '}
              · {seasons.length} Season{seasons.length === 1 ? '' : 's'} ·{' '}
              {show.quality}
              {show.rating > 0 ? ` · ★ ${show.rating.toFixed(1)}` : ''}
            </p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-semibold text-[#F3EFF8]">
              {show.title}
            </h1>
            <p className="mt-3 text-sm text-[#B9B2CE] leading-relaxed">
              {show.synopsis}
            </p>
            <p className="mt-2 text-xs text-[#B9B2CE]/80 inline-flex flex-wrap items-center gap-1.5">
              <span>Created by {show.directorOrCreator} · {show.genres.join(' · ')}</span>
              <span className="inline-flex items-center gap-1 text-[#FFD592]">
                · <AudioLines className="w-3.5 h-3.5 text-[#FF9A5C]" /> Dolby Atmos
              </span>
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {nextToPlay && (
                <button
                  type="button"
                  onClick={() => onPlayEpisode(show, nextToPlay, selectedResolution)}
                  className="px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold inline-flex items-center gap-2 hover:bg-white transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {nextToPlay.progressSeconds > 0
                    ? `Resume S${nextToPlay.season} E${nextToPlay.episode}`
                    : `Play S${nextToPlay.season} E${nextToPlay.episode}`}{' '}
                  ({selectedResolution === 'Auto' ? 'Auto' : selectedResolution.split(' ')[0]})
                </button>
              )}
              {show.trailerKey && (
                <button
                  type="button"
                  aria-pressed={showTrailer}
                  onClick={() => setShowTrailer((v) => !v)}
                  className={`px-4 py-2.5 rounded-lg border text-sm font-medium inline-flex items-center gap-2 transition-colors ${
                    showTrailer
                      ? 'border-[#FFD592] bg-[#FFD592]/15 text-[#FFD592]'
                      : 'border-white/15 bg-white/5 text-[#F3EFF8] hover:bg-white/10'
                  }`}
                >
                  <Film className="w-4 h-4" />
                  {showTrailer ? 'Hide trailer' : 'Watch trailer'}
                </button>
              )}
            </div>
          </div>

          {show.posterUrl && (
            <div className="hidden lg:block w-32 shrink-0 rounded-xl overflow-hidden border border-white/15 shadow-2xl">
              <img
                src={show.posterUrl}
                alt={`${show.title} poster`}
                referrerPolicy="no-referrer"
                className="w-full aspect-[2/3] object-cover"
              />
            </div>
          )}
        </div>
      </div>

      {showTrailer && show.trailerKey && (
        <div className="aspect-video max-w-4xl rounded-2xl overflow-hidden border border-white/15 bg-black shadow-2xl">
          <iframe
            title={`${show.title} official trailer`}
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
              show.trailerKey
            )}?autoplay=1&rel=0`}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      )}

      {/* Season Tabs & Episode Stream Quality Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        {seasons.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto">
            {seasons.map((seasonNum) => (
              <button
                key={seasonNum}
                type="button"
                aria-pressed={selectedSeason === seasonNum}
                onClick={() => setSelectedSeason(seasonNum)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors tabular-nums whitespace-nowrap ${
                  selectedSeason === seasonNum
                    ? 'bg-[#F3EFF8] text-[#0E0C16]'
                    : 'text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5'
                }`}
              >
                Season {seasonNum}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Episode stream resolution"
        >
          <span className="text-xs font-medium text-[#B9B2CE] mr-1">
            Quality:
          </span>
          {STANDARD_STREAM_RESOLUTIONS.map((resLabel) => {
            const active = selectedResolution === resLabel;
            const shortLabel =
              resLabel === 'Auto'
                ? 'Auto'
                : resLabel === '2160p 4K'
                ? '4K'
                : resLabel.split(' ')[0];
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
      </div>

      {loadingEpisodes && episodes.length === 0 && (
        <p className="text-sm text-[#B9B2CE]">Loading TMDB seasons and episodes...</p>
      )}

      {/* Episode Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {seasonEpisodes.map((ep) => {
          const pct =
            ep.durationSeconds > 0 ? ep.progressSeconds / ep.durationSeconds : 0;
          return (
            <button
              key={ep.id}
              type="button"
              onClick={() => onPlayEpisode(show, ep, selectedResolution)}
              className="group text-left rounded-xl border border-white/10 bg-[#1C1929]/55 p-3 hover:border-[#FFD592]/45 transition-colors flex flex-col gap-3"
            >
              <PosterArt
                title={`Episode ${ep.episode}`}
                subtitle={`${formatTimecode(ep.durationSeconds)} · ${ep.quality}`}
                artClass={ep.artClass}
                posterUrl={ep.stillUrl || show.posterUrl}
                aspect="landscape"
                progressRatio={pct}
                watched={ep.watched}
              />
              <div className="px-1 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F3EFF8] group-hover:text-[#FFD592] transition-colors">
                      {ep.episode}. {ep.title}
                    </h3>
                    {ep.watched && (
                      <CheckCircle2
                        className="w-4 h-4 text-[#FFD592] shrink-0"
                        aria-label="Watched"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#B9B2CE] leading-relaxed line-clamp-2">
                    {ep.plot}
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#B9B2CE]/80 tabular-nums">
                  {ep.quality} · {Math.round(ep.durationSeconds / 60)} min
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Series Torrent & Direct Download Controls */}
      <div className="rounded-2xl border border-white/10 bg-[#161322]/85 p-5">
        <TorrentAndDownloadSection
          media={show}
          onPlayResolution={(m, res) => {
            if (nextToPlay) onPlayEpisode(m, nextToPlay, res);
          }}
          onAttachMetadata={onAttachMetadata}
        />
      </div>
    </div>
  );
}
