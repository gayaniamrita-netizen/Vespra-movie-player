import { Info, Play, RefreshCw } from 'lucide-react';
import { EpisodeItem, MediaItem } from '../../utils/libraryEngine';
import { formatTimecode } from '../../utils/scrollMath';
import { PosterArt } from './PosterArt';

interface HomeViewProps {
  catalog: MediaItem[];
  couchMode: boolean;
  syncingTmdb?: boolean;
  lastTmdbSyncAt?: string | null;
  onSyncTmdbUpdates?: () => void;
  onPlayMedia: (media: MediaItem, episode?: EpisodeItem) => void;
  onOpenDetail: (media: MediaItem) => void;
  onOpenImporter: () => void;
}

export function HomeView({
  catalog,
  couchMode,
  syncingTmdb,
  lastTmdbSyncAt,
  onSyncTmdbUpdates,
  onPlayMedia,
  onOpenDetail,
  onOpenImporter,
}: HomeViewProps) {
  const ownedItems = catalog.filter((m) => m.inLibrary);
  const upcomingShelf = catalog.filter((m) => m.isUpcoming).slice(0, 12);
  const nonUpcomingMovies = catalog.filter((m) => m.kind === 'movie' && !m.isUpcoming);
  const moviesShelf = (
    nonUpcomingMovies.length >= 4
      ? nonUpcomingMovies
      : catalog.filter((m) => m.kind === 'movie')
  ).slice(0, 12);
  const nonUpcomingSeries = catalog.filter((m) => m.kind === 'series' && !m.isUpcoming);
  const seriesShelf = (
    nonUpcomingSeries.length >= 4
      ? nonUpcomingSeries
      : catalog.filter((m) => m.kind === 'series')
  ).slice(0, 12);
  const topRated = [...catalog].sort((a, b) => b.rating - a.rating).slice(0, 6);

  // Featured hero item: prefer in-progress movie, otherwise top TMDB movie with backdrop & trailer
  const heroItem =
    ownedItems.find(
      (m) =>
        m.kind === 'movie' &&
        m.progressSeconds > 0 &&
        m.progressSeconds < m.durationSeconds * 0.95
    ) ??
    catalog.find(
      (m) => m.kind === 'movie' && Boolean(m.backdropImage) && Boolean(m.trailerKey)
    ) ??
    catalog[0];

  const heroHasDirectStream = Boolean(
    heroItem && (heroItem.fileUrl || (heroItem.streamSources?.length ?? 0) > 0)
  );

  // Continue watching: in-progress movies + in-progress series episodes
  const continueItems: Array<{
    key: string;
    media: MediaItem;
    episode?: EpisodeItem;
    title: string;
    subtitle: string;
    ratio: number;
  }> = [];

  for (const item of ownedItems) {
    if (
      item.kind === 'movie' &&
      item.progressSeconds > 0 &&
      item.progressSeconds < item.durationSeconds * 0.95
    ) {
      continueItems.push({
        key: item.id,
        media: item,
        title: item.title,
        subtitle: `${formatTimecode(item.durationSeconds - item.progressSeconds)} left`,
        ratio: item.progressSeconds / item.durationSeconds,
      });
    }
    if (item.kind === 'series' && item.episodes) {
      const ep = item.episodes.find(
        (e) => e.progressSeconds > 0 && e.progressSeconds < e.durationSeconds * 0.95
      );
      if (ep) {
        continueItems.push({
          key: ep.id,
          media: item,
          episode: ep,
          title: item.title,
          subtitle: `S${ep.season} E${ep.episode} · ${formatTimecode(
            ep.durationSeconds - ep.progressSeconds
          )} left`,
          ratio: ep.progressSeconds / ep.durationSeconds,
        });
      }
    }
  }

  const heroPct =
    heroItem && heroItem.durationSeconds > 0
      ? Math.round((heroItem.progressSeconds / heroItem.durationSeconds) * 100)
      : 0;

  return (
    <div className="space-y-10 pb-12">
      {/* Featured Hero */}
      {heroItem && (
        <section
          aria-label="Featured film"
          className={`relative overflow-hidden rounded-2xl border border-white/10 ${heroItem.artClass}`}
        >
          {((heroItem.backdropImage?.startsWith('https://')
            ? heroItem.backdropImage
            : undefined) || heroItem.posterUrl) && (
            <img
              src={
                (heroItem.backdropImage?.startsWith('https://')
                  ? heroItem.backdropImage
                  : undefined) || heroItem.posterUrl
              }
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
                'radial-gradient(60% 80% at 82% 28%, rgba(255, 154, 92, 0.22), transparent 70%), linear-gradient(90deg, rgba(14,12,22,0.94) 0%, rgba(14,12,22,0.72) 55%, rgba(14,12,22,0.34) 100%)',
            }}
          />

          <div className="relative z-10 p-6 sm:p-10 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#FFD592] tabular-nums">
                {heroItem.isUpcoming
                  ? `Upcoming · ${heroItem.releaseDate ?? heroItem.year}`
                  : heroItem.year}{' '}
                · {heroItem.quality} · {heroItem.audio}
                {heroItem.rating > 0 ? ` · ★ ${heroItem.rating.toFixed(1)}` : ''}
              </p>
              <h1
                className={`mt-2 font-semibold text-[#F3EFF8] tracking-tight ${
                  couchMode ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl'
                }`}
              >
                {heroItem.title}
              </h1>
              <p className="mt-3 text-sm sm:text-base text-[#B9B2CE] leading-relaxed">
                {heroItem.synopsis}
              </p>

              {heroPct > 0 && heroPct < 98 && (
                <div className="mt-5 max-w-xs">
                  <div className="flex justify-between text-xs text-[#B9B2CE] tabular-nums mb-1.5">
                    <span>{heroPct}% watched</span>
                    <span>
                      {formatTimecode(
                        heroItem.durationSeconds - heroItem.progressSeconds
                      )}{' '}
                      remaining
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${heroPct}%`,
                        background: 'var(--iris)',
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onPlayMedia(heroItem)}
                  className="px-5 py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {heroItem.progressSeconds > 0
                    ? 'Resume stream'
                    : heroHasDirectStream
                    ? 'Play stream'
                    : 'Stream 4K / HD'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDetail(heroItem)}
                  className="px-4 py-2.5 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-sm font-medium flex items-center gap-2 hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <Info className="w-4 h-4" />
                  Details & Torrents
                </button>
                <button
                  type="button"
                  onClick={onOpenImporter}
                  className="px-4 py-2.5 rounded-lg border border-white/10 text-[#B9B2CE] text-sm font-medium hover:text-[#F3EFF8] transition-colors whitespace-nowrap"
                >
                  Add local files
                </button>
              </div>
            </div>

            {heroItem.posterUrl && (
              <div className="hidden lg:block w-36 shrink-0 rounded-xl overflow-hidden border border-white/15 shadow-2xl">
                <img
                  src={heroItem.posterUrl}
                  alt={`${heroItem.title} poster`}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-[2/3] object-cover"
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Continue Watching */}
      {continueItems.length > 0 && (
        <section aria-label="Continue watching">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="text-lg font-semibold text-[#F3EFF8]">
              Continue watching
            </h2>
            <span className="text-xs text-[#B9B2CE] tabular-nums">
              {continueItems.length} in progress
            </span>
          </div>
          <div
            className={`grid gap-4 ${
              couchMode
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            }`}
          >
            {continueItems.map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={() => onPlayMedia(entry.media, entry.episode)}
                className="group text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD592] transition-transform hover:-translate-y-1"
              >
                <PosterArt
                  title={entry.title}
                  subtitle={entry.subtitle}
                  artClass={entry.episode?.artClass ?? entry.media.artClass}
                  posterUrl={entry.media.posterUrl}
                  aspect="landscape"
                  progressRatio={entry.ratio}
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Trending & Latest Movies (TMDB) */}
      {moviesShelf.length > 0 && (
        <section aria-label="Trending and latest movies from TMDB">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-baseline gap-3">
              <h2 className="text-lg font-semibold text-[#F3EFF8]">
                Trending &amp; latest movies
              </h2>
              {lastTmdbSyncAt && (
                <span className="text-xs text-[#B9B2CE]/80 tabular-nums">
                  TMDB synced{' '}
                  {new Date(lastTmdbSyncAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
            {onSyncTmdbUpdates && (
              <button
                type="button"
                disabled={syncingTmdb}
                onClick={onSyncTmdbUpdates}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#1C1929] text-xs font-medium text-[#FFD592] hover:border-[#FFD592]/40 disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingTmdb ? 'animate-spin' : ''}`}
                />
                {syncingTmdb ? 'Updating...' : 'Sync TMDB'}
              </button>
            )}
          </div>
          <div
            className={`grid gap-4 ${
              couchMode
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
            }`}
          >
            {moviesShelf.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenDetail(item)}
                className="group text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD592] transition-transform hover:-translate-y-1"
              >
                <PosterArt
                  title={item.title}
                  subtitle={`${item.year} · Film${item.rating > 0 ? ` · ★ ${item.rating.toFixed(1)}` : ''}`}
                  artClass={item.artClass}
                  posterUrl={item.posterUrl}
                  inLibrary={item.inLibrary}
                  isUpcoming={item.isUpcoming}
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Upcoming Movies & TV Series (TMDB) */}
      {upcomingShelf.length > 0 && (
        <section aria-label="Upcoming movies and TV series">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="text-lg font-semibold text-[#F3EFF8]">
              Upcoming movies &amp; TV series
            </h2>
            <span className="text-xs text-[#FFD592] tabular-nums">
              {upcomingShelf.length} coming soon · Trailers ready
            </span>
          </div>
          <div
            className={`grid gap-4 ${
              couchMode
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
            }`}
          >
            {upcomingShelf.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenDetail(item)}
                className="group text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD592] transition-transform hover:-translate-y-1"
              >
                <PosterArt
                  title={item.title}
                  subtitle={`${item.releaseDate ?? item.year} · ${
                    item.kind === 'series' ? 'TV Series' : 'Film'
                  }`}
                  artClass={item.artClass}
                  posterUrl={item.posterUrl}
                  inLibrary={item.inLibrary}
                  isUpcoming
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Popular & On-Air TV Series (TMDB) */}
      {seriesShelf.length > 0 && (
        <MediaShelf
          title="Popular & on-air TV series"
          items={seriesShelf}
          couchMode={couchMode}
          onSelect={onOpenDetail}
        />
      )}

      {/* Top Rated Shelf */}
      {topRated.length > 0 && (
        <MediaShelf
          title="Top rated on TMDB"
          items={topRated}
          couchMode={couchMode}
          onSelect={onOpenDetail}
        />
      )}
    </div>
  );
}

interface MediaShelfProps {
  title: string;
  items: MediaItem[];
  couchMode: boolean;
  onSelect: (media: MediaItem) => void;
}

function MediaShelf({ title, items, couchMode, onSelect }: MediaShelfProps) {
  return (
    <section aria-label={title}>
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="text-lg font-semibold text-[#F3EFF8]">{title}</h2>
        <span className="text-xs text-[#B9B2CE] tabular-nums">
          {items.length} titles
        </span>
      </div>
      <div
        className={`grid gap-4 ${
          couchMode
            ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
            : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
        }`}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className="group text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD592] transition-transform hover:-translate-y-1"
          >
            <PosterArt
              title={item.title}
              subtitle={`${item.isUpcoming ? item.releaseDate ?? item.year : item.year}${
                item.rating > 0 ? ` · ★ ${item.rating.toFixed(1)}` : ' · Upcoming'
              }`}
              artClass={item.artClass}
              posterUrl={item.posterUrl}
              progressRatio={
                item.durationSeconds > 0
                  ? item.progressSeconds / item.durationSeconds
                  : 0
              }
              watched={item.watched}
              isUpcoming={item.isUpcoming}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
