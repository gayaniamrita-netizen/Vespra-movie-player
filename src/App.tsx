import { useCallback, useEffect, useRef, useState } from 'react';
import { CloserLook } from './components/CloserLook';
import { FeatureTour } from './components/FeatureTour';
import { Footer } from './components/Footer';
import { FormatsMarquee } from './components/FormatsMarquee';
import { Hero } from './components/Hero';
import { IrisDefs } from './components/IrisDefs';
import { IrisReveal } from './components/IrisReveal';
import { LicenceView } from './components/LicenceView';
import { MakerSection } from './components/MakerSection';
import { Navbar } from './components/Navbar';
import { PhoneSharing } from './components/PhoneSharing';
import { QuietPromises } from './components/QuietPromises';
import { AppShell } from './components/app/AppShell';
import {
  INITIAL_MEDIA_CATALOG,
  INITIAL_WATCH_HISTORY,
} from './data/librarySeed';
import {
  EpisodeItem,
  isModernTmdbSupportedItem,
  MediaItem,
  mergeTmdbUpdatesIntoCatalog,
  ParsedImportedFile,
  StreamSource,
  TorrentInfo,
  WatchSession,
} from './utils/libraryEngine';
import { computeDawnProgress } from './utils/scrollMath';

const STORAGE_KEYS = {
  catalog: 'vespera_catalog_v6',
  history: 'vespera_history_v2',
  prefs: 'vespera_prefs_v1',
  tmdbSyncAt: 'vespera_tmdb_sync_at_v3',
};

const ART_PALETTES = [
  'art-tide',
  'art-harbour',
  'art-orchard',
  'art-rain',
  'art-moons',
  'art-ember',
  'art-glass',
];

function mergeCatalogWithSeed(savedItems: MediaItem[]): MediaItem[] {
  const byId = new Map<string, MediaItem>();
  for (const seed of INITIAL_MEDIA_CATALOG) {
    byId.set(seed.id, seed);
  }
  const merged: MediaItem[] = [];
  const seen = new Set<string>();

  for (const item of savedItems) {
    const seedMatch = byId.get(item.id);
    const candidate: MediaItem = {
      ...seedMatch,
      ...item,
      posterUrl: item.posterUrl || seedMatch?.posterUrl,
      backdropImage: item.backdropImage || seedMatch?.backdropImage,
      trailerKey: item.trailerKey ?? seedMatch?.trailerKey,
      streamSources: item.streamSources?.length
        ? item.streamSources
        : seedMatch?.streamSources,
      torrentInfo: item.torrentInfo ?? seedMatch?.torrentInfo,
      fileUrl: undefined,
      episodes: item.episodes?.map((e) => ({ ...e, fileUrl: undefined })),
    };
    if (!isModernTmdbSupportedItem(candidate)) continue;
    seen.add(candidate.id);
    merged.push(candidate);
  }

  for (const seed of INITIAL_MEDIA_CATALOG) {
    if (!seen.has(seed.id) && isModernTmdbSupportedItem(seed)) {
      merged.unshift(seed);
    }
  }
  return merged;
}

export default function App() {
  const [mode, setMode] = useState<'app' | 'tour' | 'licence'>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'licence' || window.location.hash === '#licence') {
      return 'licence';
    }
    if (params.get('view') === 'tour') {
      return 'tour';
    }
    return 'app';
  });

  const [catalog, setCatalog] = useState<MediaItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.catalog);
      if (saved) {
        const parsed = JSON.parse(saved) as MediaItem[];
        const merged = mergeCatalogWithSeed(parsed);
        if (merged.length > 0) return merged;
      }
    } catch {
      // Ignore storage errors
    }
    return INITIAL_MEDIA_CATALOG;
  });

  const [watchHistory, setWatchHistory] = useState<WatchSession[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.history);
      if (saved) return JSON.parse(saved) as WatchSession[];
    } catch {
      // Ignore storage errors
    }
    return INITIAL_WATCH_HISTORY;
  });

  const [prefs, setPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.prefs);
      if (saved) {
        return JSON.parse(saved) as {
          couchMode: boolean;
          dualSubtitles: boolean;
          sharingEnabled: boolean;
        };
      }
    } catch {
      // Ignore storage errors
    }
    return { couchMode: false, dualSubtitles: true, sharingEnabled: true };
  });

  const [navSolid, setNavSolid] = useState(false);
  const [fetchingPosters, setFetchingPosters] = useState(false);
  const [syncingTmdb, setSyncingTmdb] = useState(false);
  const [lastTmdbSyncAt, setLastTmdbSyncAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.tmdbSyncAt);
    } catch {
      return null;
    }
  });
  const attemptedPosterIdsRef = useRef<Set<string>>(new Set());
  const initialTmdbSyncRef = useRef(false);

  // Persist catalog, history, and prefs to localStorage
  useEffect(() => {
    try {
      const serializable = catalog.map((item) => ({
        ...item,
        fileUrl: undefined,
        episodes: item.episodes?.map((e) => ({ ...e, fileUrl: undefined })),
      }));
      localStorage.setItem(STORAGE_KEYS.catalog, JSON.stringify(serializable));
    } catch {
      // Ignore quota errors
    }
  }, [catalog]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(watchHistory));
    } catch {
      // Ignore quota errors
    }
  }, [watchHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(prefs));
    } catch {
      // Ignore quota errors
    }
  }, [prefs]);

  const fetchMissingPosters = useCallback(
    async (itemsToFetch: MediaItem[], force = false) => {
      const targets = itemsToFetch.filter(
        (item) =>
          (!item.posterUrl ||
            (item.posterUrl.includes('archive.org/services/img') && !item.tmdbId) ||
            force) &&
          (force || !attemptedPosterIdsRef.current.has(item.id))
      );
      if (targets.length === 0) return;

      setFetchingPosters(true);
      try {
        for (const item of targets) {
          attemptedPosterIdsRef.current.add(item.id);
          try {
            const res = await fetch(
              `/api/metadata/poster?title=${encodeURIComponent(
                item.title
              )}&kind=${item.kind}&year=${item.year}`
            );
            if (!res.ok) continue;
            const meta = (await res.json()) as {
              posterUrl?: string | null;
              backdropUrl?: string;
              tmdbId?: number;
              synopsis?: string;
              genres?: string[];
              rating?: number;
              directorOrCreator?: string;
              trailerKey?: string;
              source?: string;
            };
            if (meta.posterUrl) {
              setCatalog((prev) =>
                prev.map((m) =>
                  m.id === item.id
                    ? {
                        ...m,
                        posterUrl: meta.posterUrl ?? m.posterUrl,
                        backdropImage: meta.backdropUrl ?? m.backdropImage,
                        tmdbId: meta.tmdbId ?? m.tmdbId,
                        trailerKey: meta.trailerKey ?? m.trailerKey,
                        genres:
                          meta.genres && meta.genres.length > 0 && meta.source === 'tmdb'
                            ? meta.genres
                            : m.genres,
                        rating:
                          meta.rating && meta.source === 'tmdb'
                            ? meta.rating
                            : m.rating,
                        directorOrCreator:
                          m.directorOrCreator === 'Local library' &&
                          meta.directorOrCreator
                            ? meta.directorOrCreator
                            : m.directorOrCreator,
                        synopsis:
                          m.synopsis.startsWith('Imported locally') && meta.synopsis
                            ? meta.synopsis
                            : m.synopsis,
                      }
                    : m
                )
              );
            }
          } catch {
            // Skip individual network error cleanly
          }
        }
      } finally {
        setFetchingPosters(false);
      }
    },
    []
  );

  const syncTmdbCatalog = useCallback(async (force = false, page = 1) => {
    setSyncingTmdb(true);
    try {
      const qs = (cat: string) =>
        `/api/tmdb/updates?category=${cat}&page=${page}${force ? '&force=1' : ''}`;
      const responses = await Promise.all([
        fetch(qs('movie')),
        fetch(qs('series')),
        fetch(qs('upcoming')),
      ]);

      const collected: MediaItem[] = [];
      let latestUpdatedAt: string | undefined;

      for (const res of responses) {
        if (!res.ok) continue;
        const data = (await res.json()) as {
          items?: MediaItem[];
          updatedAt?: string;
        };
        if (data.items && data.items.length > 0) {
          collected.push(...data.items);
        }
        if (data.updatedAt) {
          latestUpdatedAt = data.updatedAt;
        }
      }

      if (collected.length > 0) {
        setCatalog((prev) => mergeTmdbUpdatesIntoCatalog(prev, collected));
        const stamp = latestUpdatedAt || new Date().toISOString();
        setLastTmdbSyncAt(stamp);
        try {
          localStorage.setItem(STORAGE_KEYS.tmdbSyncAt, stamp);
        } catch {
          // Ignore storage error
        }
      }
    } catch {
      // Ignore temporary network failures cleanly
    } finally {
      setSyncingTmdb(false);
    }
  }, []);

  const handleLoadMoreTmdb = useCallback(
    async (
      category: 'movie' | 'series' | 'upcoming',
      page: number
    ): Promise<number> => {
      try {
        const res = await fetch(
          `/api/tmdb/updates?category=${category}&page=${page}`
        );
        if (!res.ok) return 0;
        const data = (await res.json()) as { items?: MediaItem[] };
        const items = data.items ?? [];
        if (items.length > 0) {
          setCatalog((prev) => mergeTmdbUpdatesIntoCatalog(prev, items));
        }
        return items.length;
      } catch {
        return 0;
      }
    },
    []
  );

  const handleMergeCatalogItems = useCallback((items: MediaItem[]) => {
    if (!items.length) return;
    setCatalog((prev) => mergeTmdbUpdatesIntoCatalog(prev, items));
  }, []);

  // Auto-fetch missing/TMDB posters and automatically sync latest TMDB movies & TV series
  useEffect(() => {
    if (mode !== 'app') return;
    fetchMissingPosters(catalog);
  }, [catalog, fetchMissingPosters, mode]);

  useEffect(() => {
    if (mode !== 'app') return;
    if (!initialTmdbSyncRef.current) {
      initialTmdbSyncRef.current = true;
      syncTmdbCatalog(false);
    }
    const intervalId = window.setInterval(() => {
      syncTmdbCatalog(true);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [mode, syncTmdbCatalog]);

  useEffect(() => {
    if (mode === 'app') return;
    const root = document.documentElement;
    let ticking = false;

    const updateScrollVars = () => {
      ticking = false;
      const y = window.scrollY;
      setNavSolid(y > 24);
      const dawn = computeDawnProgress(
        y,
        root.scrollHeight,
        window.innerHeight
      );
      root.style.setProperty('--dawn', dawn.toFixed(3));
    };

    const onScrollOrResize = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateScrollVars);
      }
    };

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    updateScrollVars();

    return () => {
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [mode]);

  const handleSaveProgress = (
    mediaId: string,
    episodeId: string | undefined,
    seconds: number,
    finished: boolean,
    watchedMinutesDelta: number
  ) => {
    let loggedTitle = '';
    let loggedSubtitle: string | undefined;
    let loggedArt = 'art-tide';

    setCatalog((prev) =>
      prev.map((item) => {
        if (item.id !== mediaId) return item;
        loggedTitle = item.title;
        loggedArt = item.artClass;

        if (episodeId && item.episodes) {
          const updatedEpisodes = item.episodes.map((ep) => {
            if (ep.id !== episodeId) return ep;
            loggedSubtitle = `S${ep.season} E${ep.episode} · ${ep.title}`;
            loggedArt = ep.artClass;
            return {
              ...ep,
              progressSeconds: finished ? ep.durationSeconds : seconds,
              watched: finished || ep.watched,
            };
          });
          return { ...item, episodes: updatedEpisodes };
        }

        return {
          ...item,
          progressSeconds: finished ? item.durationSeconds : seconds,
          watched: finished || item.watched,
        };
      })
    );

    if (loggedTitle) {
      const now = new Date();
      const timeLabel = now.toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
      const newSession: WatchSession = {
        id: `ws-${Date.now()}`,
        mediaId,
        episodeId,
        title: loggedTitle,
        subtitle: loggedSubtitle,
        watchedMinutes: watchedMinutesDelta,
        timeRange: `Ended ${timeLabel}`,
        dayLabel: 'Tonight',
        dayOffset: 0,
        finished,
        artClass: loggedArt,
      };
      setWatchHistory((prev) => [newSession, ...prev]);
    }
  };

  const handleToggleWatched = (mediaId: string) => {
    setCatalog((prev) =>
      prev.map((item) => {
        if (item.id !== mediaId) return item;
        const nextWatched = !item.watched;
        return {
          ...item,
          watched: nextWatched,
          progressSeconds: nextWatched ? item.durationSeconds : 0,
        };
      })
    );
  };

  const handleAttachMetadata = useCallback(
    (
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
    ) => {
      setCatalog((prev) =>
        prev.map((item) =>
          item.id === mediaId
            ? {
                ...item,
                posterUrl: patch.posterUrl ?? item.posterUrl,
                backdropImage: patch.backdropImage ?? item.backdropImage,
                streamSources: patch.streamSources ?? item.streamSources,
                torrentInfo: patch.torrentInfo ?? item.torrentInfo,
                archiveIdentifier:
                  patch.archiveIdentifier ?? item.archiveIdentifier,
                tmdbId: patch.tmdbId ?? item.tmdbId,
                trailerKey: patch.trailerKey ?? item.trailerKey,
                directorOrCreator:
                  patch.directorOrCreator ?? item.directorOrCreator,
                durationSeconds: patch.durationSeconds ?? item.durationSeconds,
                episodes: patch.episodes ?? item.episodes,
                genres: patch.genres ?? item.genres,
                rating: patch.rating ?? item.rating,
                synopsis: patch.synopsis ?? item.synopsis,
              }
            : item
        )
      );
    },
    []
  );

  const handleAddOnlineItem = (item: MediaItem) => {
    setCatalog((prev) => {
      if (prev.some((m) => m.id === item.id)) return prev;
      return [item, ...prev];
    });
  };

  const handleImportFiles = (
    imported: Array<{
      filename: string;
      fileUrl?: string;
      parsed: ParsedImportedFile;
    }>
  ) => {
    setCatalog((prev) => {
      const next = [...prev];
      imported.forEach((entry, idx) => {
        const { parsed, fileUrl, filename } = entry;
        const artClass = ART_PALETTES[(next.length + idx) % ART_PALETTES.length];

        if (parsed.kind === 'series') {
          const existingSeries = next.find(
            (m) =>
              m.kind === 'series' &&
              m.title.toLowerCase() === parsed.title.toLowerCase()
          );
          const newEp = {
            id: `ep-${Date.now()}-${idx}`,
            season: parsed.season ?? 1,
            episode: parsed.episode ?? 1,
            title: `Episode ${parsed.episode ?? 1}`,
            plot: `Imported from ${filename}`,
            durationSeconds: 2700,
            quality: parsed.quality,
            artClass,
            progressSeconds: 0,
            watched: false,
            fileUrl,
            filename,
          };

          if (existingSeries) {
            existingSeries.inLibrary = true;
            existingSeries.episodes = [
              ...(existingSeries.episodes ?? []),
              newEp,
            ];
          } else {
            next.unshift({
              id: `series-${Date.now()}-${idx}`,
              kind: 'series',
              title: parsed.title,
              year: parsed.year,
              genres: ['Drama'],
              rating: 8.5,
              quality: parsed.quality,
              codec: parsed.codec,
              audio: parsed.audio,
              durationSeconds: 2700,
              progressSeconds: 0,
              inLibrary: true,
              watched: false,
              synopsis: `Local series recognised from ${filename}.`,
              directorOrCreator: 'Local library',
              artClass,
              chapters: [],
              episodes: [newEp],
            });
          }
        } else {
          next.unshift({
            id: `movie-${Date.now()}-${idx}`,
            kind: 'movie',
            title: parsed.title,
            year: parsed.year,
            genres: ['Drama'],
            rating: 8.4,
            quality: parsed.quality,
            codec: parsed.codec,
            audio: parsed.audio,
            durationSeconds: 6300,
            progressSeconds: 0,
            inLibrary: true,
            watched: false,
            synopsis: `Imported locally from ${filename}. Ready for playback with automatic subtitle detection.`,
            directorOrCreator: 'Local library',
            artClass,
            fileUrl,
            filename,
            chapters: [
              { title: 'Opening', atSeconds: 0 },
              { title: 'Midpoint', atSeconds: 3150 },
            ],
          });
        }
      });
      return next;
    });
  };

  if (mode === 'app') {
    return (
      <>
        <AppShell
          catalog={catalog}
          watchHistory={watchHistory}
          couchMode={prefs.couchMode}
          dualSubtitles={prefs.dualSubtitles}
          sharingEnabled={prefs.sharingEnabled}
          fetchingPosters={fetchingPosters}
          syncingTmdb={syncingTmdb}
          lastTmdbSyncAt={lastTmdbSyncAt}
          onToggleCouchMode={() =>
            setPrefs((p) => ({ ...p, couchMode: !p.couchMode }))
          }
          onToggleDualSubtitles={() =>
            setPrefs((p) => ({ ...p, dualSubtitles: !p.dualSubtitles }))
          }
          onToggleSharing={() =>
            setPrefs((p) => ({ ...p, sharingEnabled: !p.sharingEnabled }))
          }
          onImportFiles={handleImportFiles}
          onAddOnlineItem={handleAddOnlineItem}
          onAttachMetadata={handleAttachMetadata}
          onRefreshPosters={() => fetchMissingPosters(catalog, true)}
          onSyncTmdbUpdates={() => syncTmdbCatalog(true)}
          onLoadMoreTmdb={handleLoadMoreTmdb}
          onMergeCatalogItems={handleMergeCatalogItems}
          onSaveProgress={handleSaveProgress}
          onToggleWatched={handleToggleWatched}
          onClearHistory={() => setWatchHistory([])}
          onOpenProductTour={() => {
            setMode('tour');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
        <IrisDefs />
      </>
    );
  }

  return (
    <>
      <div className="sky" aria-hidden="true" />
      <Navbar
        solid={navSolid}
        isLicenceView={mode === 'licence'}
        onOpenApp={() => {
          setMode('app');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
        onBackToSite={() => {
          setMode('tour');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
      />

      {mode === 'licence' ? (
        <LicenceView
          onBackToSite={() => {
            setMode('tour');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      ) : (
        <main id="top">
          <Hero />
          <IrisReveal />
          <CloserLook />
          <FormatsMarquee />
          <FeatureTour />
          <PhoneSharing />
          <QuietPromises />
          <MakerSection />
        </main>
      )}

      {mode !== 'licence' && (
        <Footer
          onOpenLicence={() => {
            setMode('licence');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      )}
      <IrisDefs />
    </>
  );
}
