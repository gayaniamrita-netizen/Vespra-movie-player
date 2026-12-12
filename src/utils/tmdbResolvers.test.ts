import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTmdbImageUrl,
  isAllowedRemoteMediaUrl,
  mapTmdbGenreIds,
  pickBestTmdbMatch,
  pickBestTmdbTrailerKey,
} from './metadataResolvers.ts';
import {
  filterAndSortMedia,
  isModernTmdbSupportedItem,
  MediaItem,
  mergeTmdbUpdatesIntoCatalog,
  normalizeSearchText,
} from './libraryEngine.ts';

test('buildTmdbImageUrl constructs w500 poster and w1280 backdrop URLs cleanly', () => {
  assert.equal(
    buildTmdbImageUrl('/abc123.jpg', 'poster'),
    'https://image.tmdb.org/t/p/w500/abc123.jpg'
  );
  assert.equal(
    buildTmdbImageUrl('back99.jpg', 'backdrop'),
    'https://image.tmdb.org/t/p/w1280/back99.jpg'
  );
  assert.equal(buildTmdbImageUrl(null), undefined);
  assert.equal(isAllowedRemoteMediaUrl('https://image.tmdb.org/t/p/w500/abc.jpg'), true);
});

test('mapTmdbGenreIds translates TMDB movie and TV genre IDs', () => {
  assert.deepEqual(mapTmdbGenreIds([878, 18, 53], 'movie'), ['Sci-Fi', 'Drama', 'Thriller']);
  assert.deepEqual(mapTmdbGenreIds([10765, 9648], 'series'), ['Sci-Fi', 'Mystery']);
  assert.deepEqual(mapTmdbGenreIds([], 'movie'), ['Drama']);
});

test('pickBestTmdbMatch prioritizes exact title and release year match', () => {
  const best = pickBestTmdbMatch(
    [
      {
        id: 1,
        title: 'Dune',
        release_date: '1984-12-14',
        poster_path: '/dune1984.jpg',
        popularity: 25,
      },
      {
        id: 2,
        title: 'Dune',
        release_date: '2021-10-22',
        poster_path: '/dune2021.jpg',
        popularity: 45,
      },
    ],
    'Dune',
    'movie',
    2021
  );
  assert.equal(best?.id, 2);
  assert.equal(best?.poster_path, '/dune2021.jpg');
});

test('pickBestTmdbTrailerKey selects official YouTube Trailer over unofficial clips', () => {
  const key = pickBestTmdbTrailerKey([
    { key: 'clip1', site: 'YouTube', type: 'Clip', official: true },
    { key: 'unofficial1', site: 'YouTube', type: 'Trailer', official: false },
    { key: 'officialTrailer', site: 'YouTube', type: 'Trailer', official: true },
  ]);
  assert.equal(key, 'officialTrailer');
});

test('isModernTmdbSupportedItem rejects older films and titles lacking TMDB poster or trailer', () => {
  const validModern: MediaItem = {
    id: 'tmdb-movie-438631',
    tmdbId: 438631,
    kind: 'movie',
    title: 'Dune',
    year: 2021,
    genres: ['Sci-Fi'],
    rating: 8.1,
    quality: 'HD / 4K',
    codec: 'TMDB Catalog',
    audio: 'Dolby Atmos',
    durationSeconds: 9300,
    progressSeconds: 0,
    inLibrary: false,
    watched: false,
    synopsis: 'A noble family becomes embroiled in a war for control over Arrakis.',
    directorOrCreator: 'Denis Villeneuve',
    artClass: 'art-tide',
    posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
    trailerKey: 'n9xhJrPXop4',
    chapters: [],
  };

  assert.equal(isModernTmdbSupportedItem(validModern), true);
  assert.equal(isModernTmdbSupportedItem({ ...validModern, year: 1968 }), false);
  assert.equal(isModernTmdbSupportedItem({ ...validModern, tmdbId: undefined }), false);
  assert.equal(
    isModernTmdbSupportedItem({
      ...validModern,
      posterUrl: 'https://archive.org/services/img/old',
    }),
    false
  );
  assert.equal(isModernTmdbSupportedItem({ ...validModern, trailerKey: undefined }), false);
});

test('mergeTmdbUpdatesIntoCatalog updates existing matches and appends new trending items without duplicates', () => {
  const base: MediaItem = {
    id: 'movie-1',
    kind: 'movie',
    title: 'Dune',
    year: 2021,
    genres: ['Drama'],
    rating: 7.0,
    quality: '1080p',
    codec: 'H.264',
    audio: 'AAC 5.1',
    durationSeconds: 9300,
    progressSeconds: 1200,
    inLibrary: true,
    watched: false,
    synopsis: 'Local synopsis',
    directorOrCreator: 'Denis Villeneuve',
    artClass: 'art-tide',
    tmdbId: 438631,
    posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
    trailerKey: 'n9xhJrPXop4',
    chapters: [],
  };

  const incoming: MediaItem[] = [
    {
      ...base,
      id: 'tmdb-movie-438631',
      rating: 8.1,
      posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
      backdropImage: 'https://image.tmdb.org/t/p/w1280/dune-bg.jpg',
      synopsis: 'Updated TMDB synopsis',
      inLibrary: false,
      progressSeconds: 0,
      isUpcoming: true,
      releaseDate: '2026-12-15',
    },
    {
      id: 'tmdb-series-100',
      kind: 'series',
      title: 'Severance',
      year: 2022,
      genres: ['Sci-Fi', 'Mystery'],
      rating: 8.4,
      quality: 'HD / 4K',
      codec: 'TMDB Catalog',
      audio: 'Multi',
      durationSeconds: 3000,
      progressSeconds: 0,
      inLibrary: false,
      watched: false,
      synopsis: 'Employees undergo severance procedure.',
      directorOrCreator: 'Dan Erickson',
      artClass: 'art-orchard',
      posterUrl: 'https://image.tmdb.org/t/p/w500/sev.jpg',
      trailerKey: 'xEQP4VVuyrY',
      tmdbId: 100,
      chapters: [],
    },
  ];

  const merged = mergeTmdbUpdatesIntoCatalog([base], [
    ...incoming,
    { ...incoming[1], title: 'Severance' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].rating, 8.1);
  assert.equal(merged[0].isUpcoming, true);
  assert.equal(merged[0].releaseDate, '2026-12-15');
  assert.equal(merged[0].progressSeconds, 1200);
  assert.equal(merged[0].inLibrary, true);
  assert.equal(merged[0].posterUrl, 'https://image.tmdb.org/t/p/w500/dune.jpg');
  assert.equal(merged[1].title, 'Severance');
});

test('filterAndSortMedia matches titles regardless of colons/hyphens and supports onlyUpcoming', () => {
  assert.equal(normalizeSearchText('Spider-Man: Brand New Day'), 'spider man brand new day');
  const items: MediaItem[] = [
    {
      id: 'tmdb-movie-1',
      tmdbId: 1,
      kind: 'movie',
      title: 'Avengers: Doomsday',
      year: 2026,
      releaseDate: '2026-12-15',
      isUpcoming: true,
      genres: ['Action'],
      rating: 7.4,
      quality: 'HD / 4K',
      codec: 'TMDB Catalog',
      audio: 'Dolby Atmos',
      durationSeconds: 9000,
      progressSeconds: 0,
      inLibrary: true,
      watched: false,
      synopsis: 'Upcoming.',
      directorOrCreator: 'Russo Brothers',
      artClass: 'art-tide',
      posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
      trailerKey: 'Wb8Tq_HD4E8',
      chapters: [],
    },
    {
      id: 'tmdb-movie-2',
      tmdbId: 2,
      kind: 'movie',
      title: 'Spider-Man: Brand New Day',
      year: 2026,
      releaseDate: '2026-07-29',
      isUpcoming: false,
      genres: ['Action'],
      rating: 8.4,
      quality: 'HD / 4K',
      codec: 'TMDB Catalog',
      audio: 'Dolby Atmos',
      durationSeconds: 8400,
      progressSeconds: 0,
      inLibrary: false,
      watched: false,
      synopsis: 'Released.',
      directorOrCreator: 'Destin Daniel Cretton',
      artClass: 'art-harbour',
      posterUrl: 'https://image.tmdb.org/t/p/w500/b.jpg',
      trailerKey: 'P3uI5sLosKU',
      chapters: [],
    },
  ];

  const byPunctuationFreeQuery = filterAndSortMedia(items, 'movie', {
    query: 'Avengers Doomsday',
    genre: 'All',
    decade: 'All',
    onlyOwned: false,
    onlyUpcoming: false,
    sortBy: 'rating',
  });
  assert.equal(byPunctuationFreeQuery.length, 1);
  assert.equal(byPunctuationFreeQuery[0].title, 'Avengers: Doomsday');

  const upcomingOnly = filterAndSortMedia(items, 'movie', {
    query: '',
    genre: 'All',
    decade: 'All',
    onlyOwned: false,
    onlyUpcoming: true,
    sortBy: 'rating',
  });
  assert.equal(upcomingOnly.length, 1);
  assert.equal(upcomingOnly[0].id, 'tmdb-movie-1');
});
