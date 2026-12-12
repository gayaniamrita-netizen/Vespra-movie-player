import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import {
  filterAndSortMedia,
  LibraryFilters,
  MediaItem,
  MediaKind,
} from '../../utils/libraryEngine';
import { PosterArt } from './PosterArt';

interface CatalogGridViewProps {
  kind: MediaKind;
  catalog: MediaItem[];
  couchMode: boolean;
  fetchingPosters?: boolean;
  syncingTmdb?: boolean;
  lastTmdbSyncAt?: string | null;
  onRefreshPosters?: () => void;
  onSyncTmdbUpdates?: () => void;
  onLoadMoreTmdb?: (
    category: 'movie' | 'series' | 'upcoming',
    page: number
  ) => Promise<number>;
  onMergeCatalogItems?: (items: MediaItem[]) => void;
  onSelectItem: (media: MediaItem) => void;
}

const BASE_GENRES = [
  'All',
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Fantasy',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
];
const DECADES = ['All', '2020', '2010'];

export function CatalogGridView({
  kind,
  catalog,
  couchMode,
  fetchingPosters,
  syncingTmdb,
  lastTmdbSyncAt,
  onRefreshPosters,
  onSyncTmdbUpdates,
  onLoadMoreTmdb,
  onMergeCatalogItems,
  onSelectItem,
}: CatalogGridViewProps) {
  const [filters, setFilters] = useState<LibraryFilters>({
    query: '',
    genre: 'All',
    decade: 'All',
    onlyOwned: false,
    onlyUpcoming: false,
    sortBy: 'rating',
  });
  const [searchingTmdb, setSearchingTmdb] = useState(false);
  const [tmdbPage, setTmdbPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);

  const filtered = useMemo(
    () => filterAndSortMedia(catalog, kind, filters),
    [catalog, filters, kind]
  );

  const unblockedQueryMatches = useMemo(() => {
    if (!filters.query.trim() || filtered.length > 0) return [];
    return filterAndSortMedia(catalog, kind, {
      ...filters,
      genre: 'All',
      decade: 'All',
      onlyOwned: false,
      onlyUpcoming: false,
    });
  }, [catalog, filtered.length, filters, kind]);

  // Live TMDB search whenever the user types 2+ characters
  useEffect(() => {
    const trimmed = filters.query.trim();
    if (trimmed.length < 2 || !onMergeCatalogItems) {
      setSearchingTmdb(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingTmdb(true);
      try {
        const res = await fetch(
          `/api/tmdb/search?q=${encodeURIComponent(trimmed)}&kind=${kind}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: MediaItem[] };
        if (data.results && data.results.length > 0) {
          onMergeCatalogItems(data.results);
        }
      } catch {
        // Ignore abort / transient offline search errors cleanly
      } finally {
        if (!controller.signal.aborted) {
          setSearchingTmdb(false);
        }
      }
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [filters.query, kind, onMergeCatalogItems]);

  const availableGenres = useMemo(() => {
    const present = new Set<string>();
    for (const item of catalog) {
      if (item.kind === kind) {
        for (const g of item.genres) present.add(g);
      }
    }
    return BASE_GENRES.filter((g) => g === 'All' || present.has(g));
  }, [catalog, kind]);

  const resetFilters = () =>
    setFilters({
      query: '',
      genre: 'All',
      decade: 'All',
      onlyOwned: false,
      onlyUpcoming: false,
      sortBy: 'rating',
    });

  const handleLoadMore = async () => {
    if (!onLoadMoreTmdb || loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage = tmdbPage + 1;
      await onLoadMoreTmdb(
        filters.onlyUpcoming ? 'upcoming' : kind,
        nextPage
      );
      setTmdbPage(nextPage);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F3EFF8]">
            {kind === 'movie' ? 'Movies' : 'TV Shows'}
          </h1>
          <p className="text-sm text-[#B9B2CE]">
            {kind === 'movie'
              ? 'Up-to-date & upcoming TMDB releases with official posters, streaming, and torrent downloads.'
              : 'Live & upcoming TMDB series with auto-fetched posters, episode guides, and playback.'}
            {searchingTmdb && (
              <span className="ml-2 text-xs text-[#FFD592]">
                · Searching TMDB...
              </span>
            )}
            {!searchingTmdb && lastTmdbSyncAt && (
              <span className="ml-2 text-xs text-[#FFD592]/90 tabular-nums">
                · Synced{' '}
                {new Date(lastTmdbSyncAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>

        {/* Search + Sort */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#B9B2CE] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filters.query}
              onChange={(e) =>
                setFilters((f) => ({ ...f, query: e.target.value }))
              }
              placeholder={`Search all ${kind === 'movie' ? 'TMDB films' : 'TMDB shows'}...`}
              aria-label={`Search ${kind === 'movie' ? 'films' : 'shows'}`}
              className="pl-9 pr-3 py-2 rounded-lg bg-[#1C1929] border border-white/10 text-sm text-[#F3EFF8] placeholder:text-[#B9B2CE]/60 focus:outline-none focus:border-[#FFD592]"
            />
          </div>

          <select
            aria-label="Sort titles"
            value={filters.sortBy}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                sortBy: e.target.value as LibraryFilters['sortBy'],
              }))
            }
            className="px-3 py-2 rounded-lg bg-[#1C1929] border border-white/10 text-sm text-[#F3EFF8] cursor-pointer"
          >
            <option value="rating">Best rated</option>
            <option value="year">Newest</option>
            <option value="title">A–Z</option>
          </select>

          <button
            type="button"
            aria-pressed={Boolean(filters.onlyUpcoming)}
            onClick={() =>
              setFilters((f) => ({ ...f, onlyUpcoming: !f.onlyUpcoming }))
            }
            className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap ${
              filters.onlyUpcoming
                ? 'bg-[#FF9A5C] text-[#0E0C16] border-[#FF9A5C]'
                : 'bg-[#1C1929] text-[#B9B2CE] border-white/10 hover:text-white'
            }`}
          >
            Upcoming only
          </button>

          <button
            type="button"
            aria-pressed={filters.onlyOwned}
            onClick={() =>
              setFilters((f) => ({ ...f, onlyOwned: !f.onlyOwned }))
            }
            className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap ${
              filters.onlyOwned
                ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                : 'bg-[#1C1929] text-[#B9B2CE] border-white/10 hover:text-white'
            }`}
          >
            In library only
          </button>

          {onSyncTmdbUpdates && (
            <button
              type="button"
              disabled={syncingTmdb}
              onClick={onSyncTmdbUpdates}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium border border-[#FFD592]/30 bg-[#FFD592]/10 text-[#FFD592] hover:border-[#FFD592]/60 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingTmdb ? 'animate-spin' : ''}`}
              />
              {syncingTmdb ? 'Updating TMDB...' : 'Sync TMDB'}
            </button>
          )}

          {onRefreshPosters && (
            <button
              type="button"
              disabled={fetchingPosters}
              onClick={onRefreshPosters}
              className="px-3.5 py-2 rounded-lg text-sm font-medium border border-white/10 bg-[#1C1929] text-[#B9B2CE] hover:text-white hover:border-white/25 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {fetchingPosters ? 'Fetching posters...' : 'Refresh posters'}
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-y border-white/10 py-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by genre"
        >
          {availableGenres.map((genre) => (
            <button
              key={genre}
              type="button"
              aria-pressed={filters.genre === genre}
              onClick={() => setFilters((f) => ({ ...f, genre }))}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filters.genre === genre
                  ? 'bg-[#F3EFF8] text-[#0E0C16]'
                  : 'text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5'
              }`}
            >
              {genre}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1.5"
          role="group"
          aria-label="Filter by decade"
        >
          {DECADES.map((decade) => (
            <button
              key={decade}
              type="button"
              aria-pressed={filters.decade === decade}
              onClick={() => setFilters((f) => ({ ...f, decade }))}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                filters.decade === decade
                  ? 'bg-[#FF9A5C] text-[#0E0C16]'
                  : 'text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5'
              }`}
            >
              {decade === 'All' ? 'All decades' : `${decade}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Grid or Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#1C1929]/50 p-12 text-center">
          <p className="text-base font-medium text-[#F3EFF8]">
            {searchingTmdb
              ? 'Searching TMDB catalog...'
              : 'No matching titles found'}
          </p>
          <p className="mt-1 text-sm text-[#B9B2CE]">
            {unblockedQueryMatches.length > 0
              ? `Found ${unblockedQueryMatches.length} matching title${
                  unblockedQueryMatches.length === 1 ? '' : 's'
                } outside your active genre, decade, or library filters.`
              : 'Try another title or clear your active genre, decade, and upcoming filters.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {unblockedQueryMatches.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    genre: 'All',
                    decade: 'All',
                    onlyOwned: false,
                    onlyUpcoming: false,
                  }))
                }
                className="px-4 py-2 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold hover:bg-[#FFD592]"
              >
                Show {unblockedQueryMatches.length} matches across all filters
              </button>
            )}
            <button
              type="button"
              onClick={resetFilters}
              className="px-4 py-2 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold hover:bg-white"
            >
              Reset filters
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          <div
            className={`grid gap-5 ${
              couchMode
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
            }`}
          >
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className="group text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD592] transition-transform hover:-translate-y-1"
              >
                <PosterArt
                  title={item.title}
                  subtitle={`${
                    item.isUpcoming ? item.releaseDate ?? item.year : item.year
                  } · ${item.genres[0] ?? ''}${
                    item.rating > 0 ? ` · ★ ${item.rating.toFixed(1)}` : ''
                  }`}
                  artClass={item.artClass}
                  posterUrl={item.posterUrl}
                  inLibrary={item.inLibrary}
                  watched={item.watched}
                  isUpcoming={item.isUpcoming}
                  progressRatio={
                    item.durationSeconds > 0
                      ? item.progressSeconds / item.durationSeconds
                      : 0
                  }
                />
              </button>
            ))}
          </div>

          {onLoadMoreTmdb && !filters.query.trim() && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="px-5 py-2.5 rounded-lg border border-white/15 bg-[#1C1929] text-sm font-medium text-[#FFD592] hover:border-[#FFD592]/50 hover:bg-[#1C1929]/80 disabled:opacity-50 transition-colors"
              >
                {loadingMore ? 'Loading more from TMDB...' : 'Load more from TMDB'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
