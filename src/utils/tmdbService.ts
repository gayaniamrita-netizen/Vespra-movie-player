import {
  MIN_MODERN_RELEASE_YEAR,
  type EpisodeItem,
  type MediaItem,
  type MediaKind,
} from './libraryEngine.ts';
import {
  buildTmdbImageUrl,
  mapTmdbGenreIds,
  pickBestTmdbMatch,
  pickBestTmdbTrailerKey,
  type TmdbSearchResult,
  type TmdbVideoEntry,
} from './metadataResolvers.ts';

const TMDB_API_BASE = 'https://api.themoviedb.org/3';

const ART_CLASSES = [
  'art-tide',
  'art-harbour',
  'art-orchard',
  'art-rain',
  'art-moons',
  'art-ember',
  'art-glass',
];

function pickArtClass(seedId: number): string {
  return ART_CLASSES[Math.abs(seedId) % ART_CLASSES.length];
}

export async function fetchTmdbJson<T>(
  endpoint: string,
  apiKey: string,
  params: Record<string, string | number | boolean> = {},
  timeoutMs = 7000
): Promise<T | null> {
  if (!apiKey) return null;
  const searchParams = new URLSearchParams({
    api_key: apiKey,
    language: 'en-US',
  });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      searchParams.set(k, String(v));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TMDB_API_BASE}${endpoint}?${searchParams.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface TmdbDetailResponse extends TmdbSearchResult {
  runtime?: number;
  episode_run_time?: number[];
  tagline?: string;
  created_by?: Array<{ name?: string }>;
  credits?: {
    crew?: Array<{ job?: string; name?: string }>;
    cast?: Array<{ name?: string }>;
  };
  videos?: { results?: TmdbVideoEntry[] };
  seasons?: Array<{
    season_number: number;
    episode_count?: number;
    name?: string;
  }>;
}

interface TmdbSeasonResponse {
  season_number: number;
  episodes?: Array<{
    id: number;
    episode_number: number;
    season_number: number;
    name?: string;
    overview?: string;
    runtime?: number | null;
    still_path?: string | null;
    air_date?: string;
  }>;
}

export interface ResolvedTmdbPosterMeta {
  posterUrl: string | null;
  backdropUrl?: string;
  tmdbId?: number;
  synopsis?: string;
  year?: number;
  genres?: string[];
  rating?: number;
  directorOrCreator?: string;
  durationSeconds?: number;
  trailerKey?: string;
  source: string;
}

export async function resolvePosterViaTmdb(
  title: string,
  kind: MediaKind,
  year: number | undefined,
  apiKey: string
): Promise<ResolvedTmdbPosterMeta | null> {
  if (!apiKey) return null;
  const endpoint = kind === 'series' ? '/search/tv' : '/search/movie';

  const params: Record<string, string | number | boolean> = {
    query: title,
    include_adult: false,
  };
  if (year && year > 1880) {
    params[kind === 'series' ? 'first_air_date_year' : 'year'] = year;
  }

  let searchData = await fetchTmdbJson<{ results?: TmdbSearchResult[] }>(
    endpoint,
    apiKey,
    params
  );

  let match = searchData?.results
    ? pickBestTmdbMatch(searchData.results, title, kind, year)
    : null;

  // Retry without strict year constraint if year-filtered search returned no match
  if (!match && year) {
    searchData = await fetchTmdbJson<{ results?: TmdbSearchResult[] }>(
      endpoint,
      apiKey,
      { query: title, include_adult: false }
    );
    match = searchData?.results
      ? pickBestTmdbMatch(searchData.results, title, kind, year)
      : null;
  }

  if (!match) return null;

  const detail = await fetchTmdbJson<TmdbDetailResponse>(
    kind === 'series' ? `/tv/${match.id}` : `/movie/${match.id}`,
    apiKey,
    { append_to_response: 'credits,videos' }
  );

  const merged = detail ?? match;
  const posterUrl = buildTmdbImageUrl(merged.poster_path, 'poster') ?? null;
  if (!posterUrl) return null;

  const dateStr = kind === 'series' ? merged.first_air_date : merged.release_date;
  const parsedYear = dateStr && /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : year;

  const genres = detail?.genres?.length
    ? detail.genres.map((g) => (g.name === 'Science Fiction' ? 'Sci-Fi' : g.name)).slice(0, 3)
    : mapTmdbGenreIds(merged.genre_ids, kind);

  const director =
    kind === 'series'
      ? detail?.created_by?.[0]?.name || detail?.credits?.crew?.find((c) => c.job === 'Executive Producer')?.name
      : detail?.credits?.crew?.find((c) => c.job === 'Director')?.name;

  const runtimeMinutes =
    kind === 'series'
      ? detail?.episode_run_time?.[0] || 48
      : detail?.runtime || 110;

  return {
    posterUrl,
    backdropUrl: buildTmdbImageUrl(merged.backdrop_path, 'backdrop'),
    tmdbId: merged.id,
    synopsis: merged.overview || undefined,
    year: parsedYear,
    genres,
    rating: merged.vote_average ? Number(merged.vote_average.toFixed(1)) : undefined,
    directorOrCreator: director,
    durationSeconds: runtimeMinutes * 60,
    trailerKey: pickBestTmdbTrailerKey(detail?.videos?.results),
    source: 'tmdb',
  };
}

function normalizeTmdbListEntry(
  raw: TmdbSearchResult,
  kind: MediaKind,
  feed: 'trending' | 'now_playing' | 'on_the_air' | 'upcoming' | 'top_rated',
  nowIso: string,
  todayStr: string
): MediaItem | null {
  const posterUrl = buildTmdbImageUrl(raw.poster_path, 'poster');
  if (!posterUrl) return null;

  const title = (
    kind === 'series'
      ? raw.name || raw.original_name || raw.title
      : raw.title || raw.original_title || raw.name
  )?.trim();
  if (!title) return null;

  const dateStr = kind === 'series' ? raw.first_air_date : raw.release_date;
  if (!dateStr || !/^\d{4}/.test(dateStr)) return null;
  const year = Number(dateStr.slice(0, 4));
  if (year < MIN_MODERN_RELEASE_YEAR) return null;

  const isUpcoming = dateStr >= todayStr;
  const rating = raw.vote_average ? Number(raw.vote_average.toFixed(1)) : 7.5;

  return {
    id: `tmdb-${kind}-${raw.id}`,
    tmdbId: raw.id,
    kind,
    title,
    year,
    releaseDate: dateStr,
    isUpcoming,
    genres: mapTmdbGenreIds(raw.genre_ids, kind),
    rating,
    quality: 'HD / 4K',
    codec: 'TMDB Catalog',
    audio: 'Dolby Digital',
    durationSeconds: kind === 'series' ? 2880 : 6600,
    progressSeconds: 0,
    inLibrary: false,
    watched: false,
    synopsis: raw.overview || `${title} (${year}) from TMDB.`,
    directorOrCreator: 'TMDB Catalog',
    artClass: pickArtClass(raw.id),
    posterUrl,
    backdropImage: buildTmdbImageUrl(raw.backdrop_path, 'backdrop'),
    tmdbFeed: feed,
    updatedAt: nowIso,
    chapters: [],
  };
}

async function attachVerifiedTmdbTrailers(
  candidates: MediaItem[],
  apiKey: string,
  limit = 20
): Promise<MediaItem[]> {
  const slice = candidates.slice(0, limit);
  const enriched = await Promise.all(
    slice.map(async (item): Promise<MediaItem | null> => {
      if (!item.tmdbId) return null;
      const endpoint =
        item.kind === 'series' ? `/tv/${item.tmdbId}/videos` : `/movie/${item.tmdbId}/videos`;
      const videoData = await fetchTmdbJson<{ results?: TmdbVideoEntry[] }>(
        endpoint,
        apiKey,
        {},
        5000
      );
      const trailerKey = pickBestTmdbTrailerKey(videoData?.results);
      if (!trailerKey) return null;
      return {
        ...item,
        trailerKey,
      };
    })
  );

  return enriched.filter((item): item is MediaItem => item !== null);
}

export async function fetchTmdbUpdatesFeed(
  apiKey: string,
  category: 'all' | 'movie' | 'series' | 'upcoming' = 'all',
  page = 1
): Promise<{ items: MediaItem[]; updatedAt: string; page: number }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayStr = nowIso.slice(0, 10);
  const safePage = Math.max(1, Math.min(20, Math.floor(page) || 1));
  if (!apiKey) return { items: [], updatedAt: nowIso, page: safePage };

  const tasks: Array<
    Promise<{
      kind: MediaKind;
      feed: 'trending' | 'now_playing' | 'on_the_air' | 'upcoming' | 'top_rated';
      data: { results?: TmdbSearchResult[] } | null;
    }>
  > = [];

  if (category === 'upcoming') {
    tasks.push(
      fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/movie/upcoming', apiKey, {
        page: safePage,
      }).then((data) => ({ kind: 'movie', feed: 'upcoming', data })),
      fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/discover/tv', apiKey, {
        'first_air_date.gte': todayStr,
        sort_by: 'popularity.desc',
        page: safePage,
      }).then((data) => ({ kind: 'series', feed: 'upcoming', data }))
    );
  } else {
    if (category !== 'series') {
      tasks.push(
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/trending/movie/week', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'movie', feed: 'trending', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/movie/now_playing', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'movie', feed: 'now_playing', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/movie/upcoming', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'movie', feed: 'upcoming', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/movie/popular', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'movie', feed: 'top_rated', data }))
      );
    }

    if (category !== 'movie') {
      tasks.push(
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/trending/tv/week', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'series', feed: 'trending', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/tv/on_the_air', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'series', feed: 'on_the_air', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/tv/popular', apiKey, {
          page: safePage,
        }).then((data) => ({ kind: 'series', feed: 'top_rated', data })),
        fetchTmdbJson<{ results?: TmdbSearchResult[] }>('/discover/tv', apiKey, {
          'first_air_date.gte': todayStr,
          sort_by: 'popularity.desc',
          page: safePage,
        }).then((data) => ({ kind: 'series', feed: 'upcoming', data }))
      );
    }
  }

  const responses = await Promise.all(tasks);
  const seen = new Set<string>();
  const movieCandidates: MediaItem[] = [];
  const seriesCandidates: MediaItem[] = [];

  for (const res of responses) {
    const list = res.data?.results ?? [];
    for (const raw of list) {
      const key = `${res.kind}:${raw.id}`;
      if (seen.has(key)) continue;
      const item = normalizeTmdbListEntry(raw, res.kind, res.feed, nowIso, todayStr);
      if (item) {
        if (category === 'upcoming' && !item.isUpcoming) continue;
        seen.add(key);
        if (item.kind === 'movie') movieCandidates.push(item);
        else seriesCandidates.push(item);
      }
    }
  }

  // Keep total Worker subrequests safely under Cloudflare's 50-subrequest limit per invocation
  const perKindLimit = category === 'movie' || category === 'series' ? 24 : 14;

  const [verifiedMovies, verifiedSeries] = await Promise.all([
    category === 'series'
      ? Promise.resolve([])
      : attachVerifiedTmdbTrailers(movieCandidates, apiKey, perKindLimit),
    category === 'movie'
      ? Promise.resolve([])
      : attachVerifiedTmdbTrailers(seriesCandidates, apiKey, perKindLimit),
  ]);

  return {
    items: [...verifiedMovies, ...verifiedSeries],
    updatedAt: nowIso,
    page: safePage,
  };
}

export async function searchTmdbCatalog(
  query: string,
  kind: 'all' | 'movie' | 'series',
  apiKey: string,
  page = 1
): Promise<MediaItem[]> {
  if (!apiKey) return [];
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  const safePage = Math.max(1, Math.min(10, Math.floor(page) || 1));

  if (!query.trim()) {
    const { items } = await fetchTmdbUpdatesFeed(apiKey, kind, safePage);
    return items.slice(0, 20);
  }

  const endpoint =
    kind === 'movie'
      ? '/search/movie'
      : kind === 'series'
      ? '/search/tv'
      : '/search/multi';

  const data = await fetchTmdbJson<{ results?: TmdbSearchResult[] }>(endpoint, apiKey, {
    query: query.trim(),
    include_adult: false,
    page: safePage,
  });

  const results = data?.results ?? [];
  const candidates: MediaItem[] = [];

  for (const raw of results) {
    if (raw.media_type === 'person') continue;
    const resolvedKind: MediaKind =
      kind === 'all'
        ? raw.media_type === 'tv'
          ? 'series'
          : 'movie'
        : kind;
    const item = normalizeTmdbListEntry(raw, resolvedKind, 'trending', nowIso, todayStr);
    if (item) candidates.push(item);
    if (candidates.length >= 12) break;
  }

  const verified = await attachVerifiedTmdbTrailers(candidates, apiKey, 12);
  return verified.slice(0, 12);
}

export async function fetchTmdbFullDetails(
  tmdbId: number,
  kind: MediaKind,
  apiKey: string
): Promise<{
  tmdbId: number;
  kind: MediaKind;
  title: string;
  year: number;
  synopsis: string;
  posterUrl?: string;
  backdropImage?: string;
  genres: string[];
  rating: number;
  directorOrCreator: string;
  durationSeconds: number;
  trailerKey?: string;
  episodes?: EpisodeItem[];
} | null> {
  if (!apiKey || !Number.isFinite(tmdbId)) return null;

  const detail = await fetchTmdbJson<TmdbDetailResponse>(
    kind === 'series' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`,
    apiKey,
    { append_to_response: 'credits,videos' }
  );
  if (!detail) return null;

  const title = (
    kind === 'series'
      ? detail.name || detail.original_name || detail.title
      : detail.title || detail.original_title || detail.name
  )?.trim() ?? 'Untitled';

  const dateStr = kind === 'series' ? detail.first_air_date : detail.release_date;
  const year = dateStr && /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : 2025;
  const genres = detail.genres?.length
    ? detail.genres
        .map((g) => (g.name === 'Science Fiction' ? 'Sci-Fi' : g.name))
        .slice(0, 3)
    : ['Drama'];

  const directorOrCreator =
    kind === 'series'
      ? detail.created_by?.map((c) => c.name).filter(Boolean).join(', ') ||
        detail.credits?.cast?.slice(0, 2).map((c) => c.name).filter(Boolean).join(', ') ||
        'TMDB Series'
      : detail.credits?.crew?.find((c) => c.job === 'Director')?.name ||
        detail.credits?.cast?.slice(0, 2).map((c) => c.name).filter(Boolean).join(', ') ||
        'TMDB Cinema';

  const durationSeconds =
    ((kind === 'series'
      ? detail.episode_run_time?.[0] || 48
      : detail.runtime || 110) as number) * 60;

  let episodes: EpisodeItem[] | undefined;
  if (kind === 'series' && detail.seasons?.length) {
    const validSeasons = detail.seasons
      .filter((s) => s.season_number >= 1)
      .slice(0, 3);
    const seasonPayloads = await Promise.all(
      validSeasons.map((s) =>
        fetchTmdbJson<TmdbSeasonResponse>(
          `/tv/${tmdbId}/season/${s.season_number}`,
          apiKey
        )
      )
    );
    const epList: EpisodeItem[] = [];
    for (const seasonData of seasonPayloads) {
      if (!seasonData?.episodes) continue;
      for (const ep of seasonData.episodes.slice(0, 12)) {
        epList.push({
          id: `tmdb-ep-${tmdbId}-s${ep.season_number}e${ep.episode_number}`,
          season: ep.season_number,
          episode: ep.episode_number,
          title: ep.name || `Episode ${ep.episode_number}`,
          plot: ep.overview || `Season ${ep.season_number}, Episode ${ep.episode_number}`,
          durationSeconds: (ep.runtime || 45) * 60,
          quality: 'HD / 4K',
          artClass: pickArtClass(ep.id),
          progressSeconds: 0,
          watched: false,
          stillUrl: buildTmdbImageUrl(ep.still_path, 'still'),
        });
      }
    }
    if (epList.length > 0) {
      episodes = epList;
    }
  }

  return {
    tmdbId: detail.id,
    kind,
    title,
    year,
    synopsis: detail.overview || `${title} (${year})`,
    posterUrl: buildTmdbImageUrl(detail.poster_path, 'poster'),
    backdropImage: buildTmdbImageUrl(detail.backdrop_path, 'backdrop'),
    genres,
    rating: detail.vote_average ? Number(detail.vote_average.toFixed(1)) : 7.5,
    directorOrCreator,
    durationSeconds,
    trailerKey: pickBestTmdbTrailerKey(detail.videos?.results),
    episodes,
  };
}
