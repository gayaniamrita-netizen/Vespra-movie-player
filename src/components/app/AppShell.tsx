import { useState } from 'react';
import {
  BarChart3,
  Compass,
  Film,
  FolderPlus,
  Gamepad2,
  Home,
  Info,
  Smartphone,
  Tv,
} from 'lucide-react';
import {
  EpisodeItem,
  MediaItem,
  ParsedImportedFile,
  StreamSource,
  TorrentInfo,
  WatchSession,
} from '../../utils/libraryEngine';
import { CatalogGridView } from './CatalogGridView';
import { DiscoverTorrentsView } from './DiscoverTorrentsView';
import { HomeView } from './HomeView';
import { LibraryImporterModal } from './LibraryImporterModal';
import { MediaDetailModal } from './MediaDetailModal';
import { PhoneCompanionView } from './PhoneCompanionView';
import { ShowDetailView } from './ShowDetailView';
import { StatsView } from './StatsView';
import { StreamLaunchRequest, StreamMagnetModal } from './StreamMagnetModal';
import { ActivePlaybackTarget, VideoPlayerModal } from './VideoPlayerModal';

export type AppSection =
  | 'home'
  | 'discover'
  | 'movies'
  | 'shows'
  | 'stats'
  | 'phone';

interface AppShellProps {
  catalog: MediaItem[];
  watchHistory: WatchSession[];
  couchMode: boolean;
  dualSubtitles: boolean;
  sharingEnabled: boolean;
  fetchingPosters?: boolean;
  syncingTmdb?: boolean;
  lastTmdbSyncAt?: string | null;
  onToggleCouchMode: () => void;
  onToggleDualSubtitles: () => void;
  onToggleSharing: () => void;
  onImportFiles: (
    items: Array<{ filename: string; fileUrl?: string; parsed: ParsedImportedFile }>
  ) => void;
  onAddOnlineItem: (item: MediaItem) => void;
  onAttachMetadata: (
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
  onRefreshPosters: () => void;
  onSyncTmdbUpdates?: () => void;
  onLoadMoreTmdb?: (
    category: 'movie' | 'series' | 'upcoming',
    page: number
  ) => Promise<number>;
  onMergeCatalogItems?: (items: MediaItem[]) => void;
  onSaveProgress: (
    mediaId: string,
    episodeId: string | undefined,
    seconds: number,
    finished: boolean,
    watchedMinutesDelta: number
  ) => void;
  onToggleWatched: (mediaId: string) => void;
  onClearHistory: () => void;
  onOpenProductTour: () => void;
}

export function AppShell({
  catalog,
  watchHistory,
  couchMode,
  dualSubtitles,
  sharingEnabled,
  fetchingPosters,
  syncingTmdb,
  lastTmdbSyncAt,
  onToggleCouchMode,
  onToggleDualSubtitles,
  onToggleSharing,
  onImportFiles,
  onAddOnlineItem,
  onAttachMetadata,
  onRefreshPosters,
  onSyncTmdbUpdates,
  onLoadMoreTmdb,
  onMergeCatalogItems,
  onSaveProgress,
  onToggleWatched,
  onClearHistory,
  onOpenProductTour,
}: AppShellProps) {
  const [section, setSection] = useState<AppSection>('home');
  const [selectedShowId, setSelectedShowId] = useState<string | null>(null);
  const [detailMovieId, setDetailMovieId] = useState<string | null>(null);
  const [launchRequest, setLaunchRequest] = useState<StreamLaunchRequest | null>(
    null
  );
  const [playbackTarget, setPlaybackTarget] =
    useState<ActivePlaybackTarget | null>(null);
  const [importerOpen, setImporterOpen] = useState(false);

  const selectedShow = selectedShowId
    ? catalog.find((m) => m.id === selectedShowId && m.kind === 'series')
    : undefined;

  const detailMovie = detailMovieId
    ? catalog.find((m) => m.id === detailMovieId)
    : undefined;

  const activeResumeItem =
    catalog.find(
      (m) =>
        m.inLibrary &&
        m.kind === 'movie' &&
        m.streamSources &&
        m.streamSources.length > 0
    ) ??
    catalog.find(
      (m) =>
        m.inLibrary &&
        m.kind === 'movie' &&
        m.progressSeconds > 0 &&
        m.progressSeconds < m.durationSeconds * 0.95
    ) ??
    catalog.find((m) => m.inLibrary && m.kind === 'movie') ??
    catalog.find((m) => m.kind === 'movie' && Boolean(m.trailerKey)) ??
    catalog[0];

  const handleSelectItem = (item: MediaItem) => {
    if (item.kind === 'series') {
      setSection('shows');
      setSelectedShowId(item.id);
    } else {
      setDetailMovieId(item.id);
    }
  };

  const handlePlayMedia = (
    media: MediaItem,
    episode?: EpisodeItem,
    startAtSeconds?: number,
    preferredResolution?: string
  ) => {
    const resolvedEpisode =
      media.kind === 'series' && !episode
        ? media.episodes?.find((e) => !e.watched) ?? media.episodes?.[0]
        : episode;

    setLaunchRequest({
      media,
      episode: resolvedEpisode,
      startAtSeconds,
      preferredResolution,
    });
  };

  const navItems: Array<{
    id: AppSection;
    label: string;
    icon: typeof Home;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover & Torrents', icon: Compass },
    { id: 'movies', label: 'Movies', icon: Film },
    { id: 'shows', label: 'TV Shows', icon: Tv },
    { id: 'stats', label: 'Stats & History', icon: BarChart3 },
    { id: 'phone', label: 'Phone Sync', icon: Smartphone },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#0E0C16] text-[#F3EFF8]">
      {/* Left Sidebar (Desktop) */}
      <aside className="w-full md:w-60 shrink-0 md:sticky md:top-0 md:h-screen border-b md:border-b-0 md:border-r border-white/10 bg-[#12101C]/85 px-4 py-4 md:py-6 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 px-2">
            <button
              type="button"
              onClick={() => {
                setSection('home');
                setSelectedShowId(null);
              }}
              className="inline-flex items-center gap-2.5 text-base font-semibold tracking-tight text-[#F3EFF8] whitespace-nowrap"
            >
              <svg
                className="w-7 h-7 shrink-0"
                viewBox="0 0 1024 1024"
                aria-hidden="true"
              >
                <use href="#iris-tile" />
              </svg>
              <span>Vespera</span>
            </button>
          </div>

          <nav
            aria-label="Library sections"
            className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-1 md:pb-0"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSelectedShowId(null);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#F3EFF8] text-[#0E0C16]'
                      : 'text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden md:flex flex-col gap-2 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => setImporterOpen(true)}
            className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-[#FFD592] hover:bg-white/5 transition-colors"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Add local files</span>
          </button>
          <button
            type="button"
            aria-pressed={couchMode}
            onClick={onToggleCouchMode}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              couchMode
                ? 'bg-[#FF9A5C]/20 text-[#FFD592] border border-[#FF9A5C]/40'
                : 'text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Gamepad2 className="w-4 h-4" />
              Couch mode
            </span>
            <span className="text-[11px]">{couchMode ? 'On' : 'Off'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenProductTour}
            className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-[#B9B2CE] hover:text-[#F3EFF8] hover:bg-white/5 transition-colors"
          >
            <Info className="w-4 h-4" />
            <span>Product tour</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0E0C16]/85 backdrop-blur-md">
          <div className="text-sm font-medium text-[#B9B2CE] truncate">
            <span className="hidden sm:inline">Vespera</span>
            <span className="hidden sm:inline mx-2 text-white/25">/</span>
            <span className="text-[#F3EFF8]">
              {selectedShow
                ? selectedShow.title
                : navItems.find((n) => n.id === section)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setImporterOpen(true)}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] hover:bg-white/10 transition-colors whitespace-nowrap md:hidden"
            >
              Add files
            </button>
            <button
              type="button"
              onClick={onOpenProductTour}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#B9B2CE] hover:text-[#F3EFF8] transition-colors whitespace-nowrap md:hidden"
            >
              Tour
            </button>
            {activeResumeItem && (
              <button
                type="button"
                onClick={() => handlePlayMedia(activeResumeItem)}
                className="px-4 py-2 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap"
              >
                Open player
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-6 pt-6 max-w-7xl w-full mx-auto">
          {section === 'home' && (
            <HomeView
              catalog={catalog}
              couchMode={couchMode}
              syncingTmdb={syncingTmdb}
              lastTmdbSyncAt={lastTmdbSyncAt}
              onSyncTmdbUpdates={onSyncTmdbUpdates}
              onPlayMedia={handlePlayMedia}
              onOpenDetail={handleSelectItem}
              onOpenImporter={() => setImporterOpen(true)}
            />
          )}

          {section === 'discover' && (
            <DiscoverTorrentsView
              catalog={catalog}
              onAddOnlineItem={onAddOnlineItem}
              onPlayDiscovered={(item, preferredRes) =>
                handlePlayMedia(item, undefined, 0, preferredRes)
              }
            />
          )}

          {section === 'movies' && (
            <CatalogGridView
              key="movies"
              kind="movie"
              catalog={catalog}
              couchMode={couchMode}
              fetchingPosters={fetchingPosters}
              syncingTmdb={syncingTmdb}
              lastTmdbSyncAt={lastTmdbSyncAt}
              onRefreshPosters={onRefreshPosters}
              onSyncTmdbUpdates={onSyncTmdbUpdates}
              onLoadMoreTmdb={onLoadMoreTmdb}
              onMergeCatalogItems={onMergeCatalogItems}
              onSelectItem={handleSelectItem}
            />
          )}

          {section === 'shows' &&
            (selectedShow ? (
              <ShowDetailView
                show={selectedShow}
                onBack={() => setSelectedShowId(null)}
                onPlayEpisode={(show, ep, preferredRes) =>
                  handlePlayMedia(show, ep, undefined, preferredRes)
                }
                onAttachMetadata={onAttachMetadata}
              />
            ) : (
              <CatalogGridView
                key="shows"
                kind="series"
                catalog={catalog}
                couchMode={couchMode}
                fetchingPosters={fetchingPosters}
                syncingTmdb={syncingTmdb}
                lastTmdbSyncAt={lastTmdbSyncAt}
                onRefreshPosters={onRefreshPosters}
                onSyncTmdbUpdates={onSyncTmdbUpdates}
                onLoadMoreTmdb={onLoadMoreTmdb}
                onMergeCatalogItems={onMergeCatalogItems}
                onSelectItem={handleSelectItem}
              />
            ))}

          {section === 'stats' && (
            <StatsView
              sessions={watchHistory}
              onClearHistory={onClearHistory}
            />
          )}

          {section === 'phone' && (
            <PhoneCompanionView
              sharingEnabled={sharingEnabled}
              onToggleSharing={onToggleSharing}
              activeResumeItem={activeResumeItem}
              onAdvancePhoneProgress={(mediaId, nextSeconds) =>
                onSaveProgress(mediaId, undefined, nextSeconds, false, 1)
              }
            />
          )}
        </main>

        {couchMode && (
          <div className="sticky bottom-0 z-20 border-t border-white/10 bg-[#12101C]/95 px-6 py-2.5 text-xs text-[#B9B2CE] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#FFD592] font-medium">
              Couch mode active · Large-screen grid enabled
            </span>
            <span>
              Tab / Arrows move focus · Enter plays · Space pauses · Esc goes back
            </span>
          </div>
        )}
      </div>

      {detailMovie && (
        <MediaDetailModal
          media={detailMovie}
          onPlay={(m, startAt, preferredRes) =>
            handlePlayMedia(m, undefined, startAt, preferredRes)
          }
          onToggleWatched={onToggleWatched}
          onAttachMetadata={onAttachMetadata}
          onClose={() => setDetailMovieId(null)}
        />
      )}

      {importerOpen && (
        <LibraryImporterModal
          onImportItems={onImportFiles}
          onClose={() => setImporterOpen(false)}
        />
      )}

      {launchRequest && (
        <StreamMagnetModal
          request={launchRequest}
          onStartPlayback={(target) => {
            setLaunchRequest(null);
            setDetailMovieId(null);
            setPlaybackTarget(target);
          }}
          onClose={() => setLaunchRequest(null)}
        />
      )}

      {playbackTarget && (
        <VideoPlayerModal
          target={playbackTarget}
          dualSubtitles={dualSubtitles}
          onToggleDualSubtitles={onToggleDualSubtitles}
          onSaveProgress={onSaveProgress}
          onPlayNextEpisode={(nextEp) =>
            setPlaybackTarget({
              media: playbackTarget.media,
              episode: nextEp,
              startAtSeconds: 0,
              preferredResolution: playbackTarget.preferredResolution,
              streamMode: playbackTarget.streamMode,
            })
          }
          onClose={() => setPlaybackTarget(null)}
        />
      )}
    </div>
  );
}
