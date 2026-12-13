import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileDown,
  Play,
  Plus,
  Search,
  Zap,
} from 'lucide-react';
import {
  FastDownloadProgress,
  runFastMultiStreamDownload,
} from '../../utils/fastDownloader';
import {
  formatBytesHuman,
  getEffectiveStreamSources,
  MediaItem,
  MediaKind,
  normalizeSearchText,
  StreamSource,
  TorrentInfo,
} from '../../utils/libraryEngine';
import { PosterArt } from './PosterArt';

interface DiscoveredResult {
  identifier: string;
  tmdbId?: number;
  title: string;
  kind: MediaKind;
  year: number;
  releaseDate?: string;
  isUpcoming?: boolean;
  rating?: number;
  genres?: string[];
  synopsis: string;
  directorOrCreator: string;
  posterUrl?: string;
  backdropImage?: string;
  trailerKey?: string;
  downloads: number;
  streamSources: StreamSource[];
  torrentInfo?: TorrentInfo;
}

interface DiscoverTorrentsViewProps {
  catalog: MediaItem[];
  onAddOnlineItem: (item: MediaItem) => void;
  onPlayDiscovered: (item: MediaItem, preferredResolution?: string) => void;
}

export function DiscoverTorrentsView({
  catalog,
  onAddOnlineItem,
  onPlayDiscovered,
}: DiscoverTorrentsViewProps) {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [results, setResults] = useState<DiscoveredResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedResMap, setSelectedResMap] = useState<Record<string, string>>({});
  const [activeFastDl, setActiveFastDl] = useState<{
    identifier: string;
    progress: FastDownloadProgress;
  } | null>(null);

  const runSearch = useCallback(
    async (q: string, kind: 'all' | 'movie' | 'series') => {
      setLoading(true);
      setErrorMsg(null);
      const normQ = normalizeSearchText(q);
      const localMatches: DiscoveredResult[] = catalog
        .filter((item) => (kind === 'all' ? true : item.kind === kind))
        .filter((item) => {
          if (!normQ) return true;
          return (
            normalizeSearchText(item.title).includes(normQ) ||
            normalizeSearchText(item.directorOrCreator).includes(normQ) ||
            item.genres.some((g) => normalizeSearchText(g).includes(normQ))
          );
        })
        .map((item) => ({
          identifier: item.archiveIdentifier || item.id,
          tmdbId: item.tmdbId,
          title: item.title,
          kind: item.kind,
          year: item.year,
          releaseDate: item.releaseDate,
          isUpcoming: item.isUpcoming,
          rating: item.rating,
          genres: item.genres,
          synopsis: item.synopsis,
          directorOrCreator: item.directorOrCreator,
          posterUrl: item.posterUrl,
          backdropImage: item.backdropImage,
          trailerKey: item.trailerKey,
          downloads: 0,
          streamSources: getEffectiveStreamSources(item),
          torrentInfo: item.torrentInfo,
        }));

      try {
        const res = await fetch(
          `/api/discover/search?q=${encodeURIComponent(q)}&kind=${kind}`
        );
        if (!res.ok) throw new Error('Search request failed');
        const data = (await res.json()) as { results?: DiscoveredResult[] };
        const remote = data.results ?? [];
        const seen = new Set(
          remote.map((r) =>
            r.tmdbId
              ? `${r.kind}:${r.tmdbId}`
              : `${r.kind}:${normalizeSearchText(r.title)}`
          )
        );
        const merged = [
          ...remote,
          ...localMatches.filter((m) => {
            const k = m.tmdbId
              ? `${m.kind}:${m.tmdbId}`
              : `${m.kind}:${normalizeSearchText(m.title)}`;
            return !seen.has(k);
          }),
        ];
        setResults(merged);
      } catch {
        if (localMatches.length > 0) {
          setResults(localMatches);
        } else {
          setErrorMsg(
            'Unable to search online archives right now. Check connection and retry.'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [catalog]
  );

  useEffect(() => {
    runSearch('', 'all');
  }, [runSearch]);

  const toMediaItem = (entry: DiscoveredResult): MediaItem => {
    const topStream = entry.streamSources[0];
    return {
      id: entry.tmdbId
        ? `tmdb-${entry.kind}-${entry.tmdbId}`
        : `archive-${entry.identifier}`,
      tmdbId: entry.tmdbId,
      kind: entry.kind,
      title: entry.title,
      year: entry.year,
      releaseDate: entry.releaseDate,
      isUpcoming: entry.isUpcoming,
      genres: entry.genres?.length
        ? entry.genres
        : [entry.kind === 'series' ? 'Mystery' : 'Drama'],
      rating: entry.rating ?? 8.2,
      quality: topStream?.label || 'HD / 4K',
      codec: topStream?.format || 'TMDB Catalog',
      audio: 'AAC 2.0',
      durationSeconds: entry.kind === 'series' ? 2880 : 5400,
      progressSeconds: 0,
      inLibrary: true,
      watched: false,
      synopsis: entry.synopsis,
      directorOrCreator: entry.directorOrCreator,
      artClass: 'art-harbour',
      posterUrl: entry.posterUrl,
      backdropImage: entry.backdropImage,
      trailerKey: entry.trailerKey,
      archiveIdentifier: entry.streamSources.length > 0 ? entry.identifier : undefined,
      streamSources: entry.streamSources,
      torrentInfo: entry.torrentInfo,
      chapters: [{ title: 'Opening', atSeconds: 0 }],
    };
  };

  const handlePlayEntry = async (entry: DiscoveredResult, preferredRes?: string) => {
    const baseItem = toMediaItem(entry);
    if (
      entry.streamSources.length === 0 &&
      entry.tmdbId &&
      !baseItem.trailerKey
    ) {
      try {
        const res = await fetch(
          `/api/tmdb/details?id=${entry.tmdbId}&kind=${entry.kind}`
        );
        if (res.ok) {
          const details = (await res.json()) as {
            trailerKey?: string;
            directorOrCreator?: string;
            durationSeconds?: number;
            backdropImage?: string;
          };
          onPlayDiscovered(
            {
              ...baseItem,
              trailerKey: details.trailerKey ?? baseItem.trailerKey,
              directorOrCreator:
                details.directorOrCreator ?? baseItem.directorOrCreator,
              durationSeconds: details.durationSeconds ?? baseItem.durationSeconds,
              backdropImage: details.backdropImage ?? baseItem.backdropImage,
            },
            preferredRes
          );
          return;
        }
      } catch {
        // Fallback cleanly to base item
      }
    }
    onPlayDiscovered(baseItem, preferredRes);
  };

  const handleFastDownload = async (entry: DiscoveredResult) => {
    const effectiveStreams = getEffectiveStreamSources({
      streamSources: entry.streamSources,
    });
    const chosenLabel =
      selectedResMap[entry.identifier] ?? effectiveStreams[0]?.label;
    const stream =
      effectiveStreams.find((s) => s.label === chosenLabel) ??
      effectiveStreams[0];
    if (!stream) return;

    const ext = stream.format.toLowerCase().includes('webm') ? 'webm' : 'mp4';
    const filename = `${entry.title.replace(/[^\w.-]+/g, '_')}_${stream.label.replace(
      /\s+/g,
      '_'
    )}.${ext}`;

    try {
      await runFastMultiStreamDownload({
        sourceUrl: stream.url,
        filename,
        threads: 6,
        onProgress: (progress) =>
          setActiveFastDl({ identifier: entry.identifier, progress }),
      });
    } catch (err) {
      setActiveFastDl({
        identifier: entry.identifier,
        progress: {
          status: 'error',
          downloadedBytes: 0,
          totalBytes: 0,
          speedBytesPerSec: 0,
          threads: 6,
          chunkProgress: [],
          errorMessage: (err as Error).message,
        },
      });
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F3EFF8]">
            Discover, Streams & Torrents
          </h1>
          <p className="text-sm text-[#B9B2CE]">
            Auto-fetch posters, switch playback resolutions online, download .torrent files directly, or run 6x parallel fast downloads.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const formQ = String(new FormData(e.currentTarget).get('q') ?? query);
            if (formQ !== query) setQuery(formQ);
            runSearch(formQ, kindFilter);
          }}
          className="flex flex-wrap items-center gap-2.5"
        >
          <div className="relative">
            <Search className="w-4 h-4 text-[#B9B2CE] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              name="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search modern movies or TV series (e.g. Dune, Avatar)..."
              aria-label="Search modern TMDB movies and TV series"
              className="w-64 sm:w-80 pl-9 pr-3 py-2 rounded-lg bg-[#1C1929] border border-white/10 text-sm text-[#F3EFF8] placeholder:text-[#B9B2CE]/60 focus:outline-none focus:border-[#FFD592]"
            />
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-lg bg-[#1C1929] border border-white/10"
            role="group"
            aria-label="Media type"
          >
            {(['all', 'movie', 'series'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kindFilter === k}
                onClick={() => {
                  setKindFilter(k);
                  runSearch(query, k);
                }}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  kindFilter === k
                    ? 'bg-[#F3EFF8] text-[#0E0C16]'
                    : 'text-[#B9B2CE] hover:text-white'
                }`}
              >
                {k === 'all' ? 'All' : k === 'movie' ? 'Movies' : 'TV Series'}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-[#FF9A5C] text-[#0E0C16] text-sm font-semibold hover:bg-[#FFD592] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[#F2576C]/35 bg-[#F2576C]/10 px-4 py-3 text-sm text-[#F3EFF8]">
          {errorMsg}
        </div>
      )}

      {loading && results.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-52 rounded-2xl border border-white/10 bg-[#1C1929]/45 animate-pulse"
            />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#1C1929]/50 p-12 text-center">
          <p className="text-base font-medium text-[#F3EFF8]">
            No TMDB-supported movies or series found for that search
          </p>
          <p className="mt-1 text-sm text-[#B9B2CE]">
            Try searching recent movies or TV series with TMDB posters and trailers such as Dune, Avatar, or Severance.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {results.map((entry) => {
            const mediaObj = toMediaItem(entry);
            const effectiveStreams = getEffectiveStreamSources(mediaObj);
            const alreadyInLib = catalog.some(
              (c) =>
                (entry.tmdbId && c.tmdbId === entry.tmdbId && c.inLibrary) ||
                (c.archiveIdentifier === entry.identifier && c.inLibrary) ||
                (c.title.toLowerCase() === entry.title.toLowerCase() && c.inLibrary)
            );
            const chosenRes =
              selectedResMap[entry.identifier] ?? 'Auto';
            const chosenStream =
              effectiveStreams.find((s) => s.label === chosenRes) ??
              effectiveStreams[0];

            const dlState =
              activeFastDl?.identifier === entry.identifier
                ? activeFastDl.progress
                : null;
            const dlPct =
              dlState && dlState.totalBytes > 0
                ? Math.min(
                    100,
                    Math.round((dlState.downloadedBytes / dlState.totalBytes) * 100)
                  )
                : 0;

            return (
              <article
                key={entry.identifier}
                className="rounded-2xl border border-white/10 bg-[#161322]/90 p-4 flex flex-col sm:flex-row gap-4"
              >
                <div className="w-32 shrink-0 mx-auto sm:mx-0">
                  <PosterArt
                    title={entry.title}
                    subtitle={String(entry.isUpcoming ? entry.releaseDate ?? entry.year : entry.year)}
                    artClass="art-harbour"
                    posterUrl={entry.posterUrl}
                    inLibrary={alreadyInLib}
                    isUpcoming={entry.isUpcoming}
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#FFD592] tabular-nums">
                      {entry.isUpcoming
                        ? `Upcoming · ${entry.releaseDate ?? entry.year}`
                        : entry.year}{' '}
                      · {entry.kind === 'series' ? 'TV Series' : 'Film'}
                      {entry.rating && entry.rating > 0
                        ? ` · ★ ${entry.rating.toFixed(1)}`
                        : ''}{' '}
                      · 4K / 1080p / 720p · Dolby Atmos
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-[#F3EFF8] truncate">
                      {entry.title}
                    </h2>
                    <p className="mt-1 text-xs text-[#B9B2CE] line-clamp-2 leading-relaxed">
                      {entry.synopsis}
                    </p>
                  </div>

                  {/* Resolution Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={chosenRes === 'Auto'}
                      onClick={() =>
                        setSelectedResMap((prev) => ({
                          ...prev,
                          [entry.identifier]: 'Auto',
                        }))
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold tabular-nums border transition-colors ${
                        chosenRes === 'Auto'
                          ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                          : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                      }`}
                    >
                      Auto
                    </button>
                    {effectiveStreams.map((src) => {
                      const active = chosenRes === src.label;
                      return (
                        <button
                          key={src.label}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setSelectedResMap((prev) => ({
                              ...prev,
                              [entry.identifier]: src.label,
                            }))
                          }
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold tabular-nums border transition-colors ${
                            active
                              ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
                              : 'bg-white/5 text-[#B9B2CE] border-white/10 hover:text-white'
                          }`}
                        >
                          {src.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Actions Row */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handlePlayEntry(entry, chosenRes)}
                      className="px-3.5 py-2 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play {chosenRes === 'Auto' ? '4K / HD' : chosenRes.split(' ')[0]}
                    </button>

                    {entry.torrentInfo?.torrentUrl && (
                      <a
                        href={`/api/torrents/archive-file?url=${encodeURIComponent(
                          entry.torrentInfo.torrentUrl
                        )}&filename=${encodeURIComponent(entry.torrentInfo.filename)}`}
                        download={entry.torrentInfo.filename}
                        className="px-3.5 py-2 rounded-lg bg-[#FFD592] text-[#0E0C16] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white transition-colors whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        .torrent ({formatBytesHuman(entry.torrentInfo.sizeBytes)})
                      </a>
                    )}

                    {chosenStream && (
                      <button
                        type="button"
                        onClick={() => handleFastDownload(entry)}
                        className="px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-[#F3EFF8] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
                      >
                        <Zap className="w-3.5 h-3.5 text-[#FF9A5C]" />
                        Fast 6x DL
                      </button>
                    )}

                    {chosenStream && (
                      <a
                        href={`/api/download/stream?url=${encodeURIComponent(
                          chosenStream.url
                        )}&filename=${encodeURIComponent(
                          `${entry.title.replace(/[^\w.-]+/g, '_')}.mp4`
                        )}&download=1`}
                        aria-label={`Direct download ${entry.title}`}
                        className="p-2 rounded-lg border border-white/10 text-[#B9B2CE] hover:text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {!alreadyInLib && (
                      <button
                        type="button"
                        onClick={() => onAddOnlineItem(mediaObj)}
                        className="px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-[#FFD592] text-xs font-medium inline-flex items-center gap-1 hover:bg-white/10 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    )}
                  </div>

                  {dlState && (
                    <div className="rounded-lg border border-white/10 bg-[#0E0C16]/80 p-2.5 text-[11px] tabular-nums space-y-1.5">
                      <div className="flex justify-between text-[#F3EFF8]">
                        <span>
                          {dlState.status === 'downloading'
                            ? `6x parallel download · ${formatBytesHuman(
                                dlState.speedBytesPerSec
                              )}/s`
                            : dlState.status === 'done'
                            ? 'Download saved'
                            : dlState.errorMessage || dlState.status}
                        </span>
                        <span className="text-[#FFD592]">{dlPct}%</span>
                      </div>
                      <div className="h-1 rounded bg-white/10 overflow-hidden">
                        <div
                          className="h-full"
                          style={{ width: `${dlPct}%`, background: 'var(--iris)' }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
