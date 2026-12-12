import { useMemo, useState } from 'react';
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
  onSelectItem,
}: CatalogGridViewProps) {
  const [filters, setFilters] = useState<LibraryFilters>({
    query: '',
    genre: 'All',
    decade: 'All',
    onlyOwned: false,
    sortBy: 'rating',
  });

  const filtered = useMemo(
    () => filterAndSortMedia(catalog, kind, filters),
    [catalog, filters, kind]
  );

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
      sortBy: 'rating',
    });

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F3EFF8]">
            {kind === 'movie' ? 'Movies' : 'TV Shows'}
          </h1>
          <p className="text-sm text-[#B9B2CE]">
            {kind === 'movie'
              ? 'Up-to-date TMDB releases and personal films with official posters, streaming, and torrent downloads.'
              : 'Live TMDB series and library shows with auto-fetched posters, episode guides, and playback.'}
            {lastTmdbSyncAt && (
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
              placeholder={`Search ${kind === 'movie' ? 'films' : 'shows'}...`}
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
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by genre">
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

        <div className="flex items-center gap-1.5" role="group" aria-label="Filter by decade">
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
            No matching titles found
          </p>
          <p className="mt-1 text-sm text-[#B9B2CE]">
            Try clearing your search or switching back to all genres and decades.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-5 px-4 py-2 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-sm font-semibold hover:bg-white"
          >
            Reset filters
          </button>
        </div>
      ) : (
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
                subtitle={`${item.year} · ${item.genres[0] ?? ''} · ★ ${item.rating.toFixed(1)}`}
                artClass={item.artClass}
                posterUrl={item.posterUrl}
                inLibrary={item.inLibrary}
                watched={item.watched}
                progressRatio={
                  item.durationSeconds > 0
                    ? item.progressSeconds / item.durationSeconds
                    : 0
                }
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
