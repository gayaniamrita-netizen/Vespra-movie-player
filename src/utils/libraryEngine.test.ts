import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveCue,
  parseSrtTimestamp,
  parseSubtitles,
} from './subtitleParser';
import {
  computeWatchStats,
  filterAndSortMedia,
  formatMinutesHuman,
  getEffectiveStreamSources,
  MediaItem,
  parseImportedMediaFilename,
  selectStreamByResolution,
  WatchSession,
} from './libraryEngine';
import {
  getAtmosProfileConfig,
  isAtmosActive,
  nextAtmosMode,
} from './atmosAudio';

test('parseSrtTimestamp converts SRT and VTT timestamps into seconds', () => {
  assert.equal(parseSrtTimestamp('00:01:05,500'), 65.5);
  assert.equal(parseSrtTimestamp('01:00:00.000'), 3600);
  assert.equal(parseSrtTimestamp('02:30.250'), 150.25);
});

test('parseSubtitles parses SRT and WebVTT blocks and strips tags', () => {
  const srt = `1
00:00:01,000 --> 00:00:04,500
Are you coming home tonight?

2
00:00:05,000 --> 00:00:08,000
<i>The tide is rising.</i>`;

  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'Are you coming home tonight?');
  assert.equal(cues[1].text, 'The tide is rising.');
  assert.equal(findActiveCue(cues, 2.5)?.id, 1);
  assert.equal(findActiveCue(cues, 4.8), null);
});

test('parseImportedMediaFilename recognizes movies, series episodes, codecs, and Dolby Vision', () => {
  const movie = parseImportedMediaFilename(
    'Ninth.Harbour.2025.2160p.DV.Atmos.x265.mkv'
  );
  assert.deepEqual(movie, {
    kind: 'movie',
    title: 'Ninth Harbour',
    year: 2025,
    quality: '4K Dolby Vision',
    codec: 'HEVC 10-bit',
    audio: 'Dolby Atmos',
  });

  const ep = parseImportedMediaFilename('neon_orchard_s02e07_1080p_WEB-DL.mp4');
  assert.equal(ep.kind, 'series');
  assert.equal(ep.title, 'Neon Orchard');
  assert.equal(ep.season, 2);
  assert.equal(ep.episode, 7);
  assert.equal(ep.quality, '1080p');
});

test('filterAndSortMedia filters by kind, genre, decade, ownership, and sorts properly', () => {
  const sample: MediaItem[] = [
    {
      id: 'a',
      kind: 'movie',
      title: 'Zeta Dawn',
      year: 2024,
      genres: ['Sci-Fi'],
      rating: 8.9,
      quality: '4K',
      codec: 'HEVC',
      audio: 'Atmos',
      durationSeconds: 6000,
      progressSeconds: 0,
      inLibrary: true,
      watched: false,
      synopsis: '',
      directorOrCreator: 'A. Director',
      artClass: 'art-tide',
      chapters: [],
    },
    {
      id: 'b',
      kind: 'movie',
      title: 'Alpha Rain',
      year: 1998,
      genres: ['Drama'],
      rating: 9.1,
      quality: '1080p',
      codec: 'H.264',
      audio: 'AAC',
      durationSeconds: 5000,
      progressSeconds: 0,
      inLibrary: false,
      watched: false,
      synopsis: '',
      directorOrCreator: 'B. Director',
      artClass: 'art-rain',
      chapters: [],
    },
  ];

  const ownedSciFi = filterAndSortMedia(sample, 'movie', {
    query: '',
    genre: 'Sci-Fi',
    decade: '2020',
    onlyOwned: true,
    sortBy: 'rating',
  });
  assert.equal(ownedSciFi.length, 1);
  assert.equal(ownedSciFi[0].id, 'a');

  const allSorted = filterAndSortMedia(sample, 'movie', {
    query: '',
    genre: 'All',
    decade: 'All',
    onlyOwned: false,
    sortBy: 'title',
  });
  assert.deepEqual(
    allSorted.map((m) => m.id),
    ['b', 'a']
  );
});

test('computeWatchStats aggregates today, week, month, and 30-day series', () => {
  const sessions: WatchSession[] = [
    {
      id: '1',
      mediaId: 'm1',
      title: 'The Long Tide',
      watchedMinutes: 124,
      timeRange: '9:10 PM – 11:14 PM',
      dayLabel: 'Tonight',
      dayOffset: 0,
      finished: true,
      artClass: 'art-tide',
    },
    {
      id: '2',
      mediaId: 'm2',
      title: 'Neon Orchard',
      watchedMinutes: 43,
      timeRange: '8:12 PM – 8:55 PM',
      dayLabel: '3 days ago',
      dayOffset: 3,
      finished: false,
      artClass: 'art-orchard',
    },
  ];

  const stats = computeWatchStats(sessions);
  assert.equal(stats.todayMinutes, 124);
  assert.equal(stats.weekMinutes, 167);
  assert.equal(stats.monthMinutes, 167);
  assert.equal(stats.completedCount, 1);
  assert.equal(stats.dailySeries.length, 30);
  assert.equal(formatMinutesHuman(124), '2h 4m');
});

test('getEffectiveStreamSources and selectStreamByResolution resolve only attached streams without wrong-film fallback', () => {
  assert.deepEqual(getEffectiveStreamSources({ streamSources: undefined }), []);
  const attached = [
    { label: '2160p 4K', resolutionHeight: 2160, url: 'https://a/4k.mp4', format: 'MP4' },
    { label: '1080p Full HD', resolutionHeight: 1080, url: 'https://a/1080.mp4', format: 'MP4' },
    { label: '720p HD', resolutionHeight: 720, url: 'https://a/720.mp4', format: 'MP4' },
  ];
  const streams = getEffectiveStreamSources({ streamSources: attached });
  assert.equal(streams.length, 3);
  assert.equal(selectStreamByResolution(streams, 'Auto')?.resolutionHeight, 1080);
  assert.equal(selectStreamByResolution(streams, '2160p 4K')?.resolutionHeight, 2160);
  assert.equal(selectStreamByResolution(streams, '4K')?.resolutionHeight, 2160);
  assert.equal(selectStreamByResolution(streams, '1080p')?.resolutionHeight, 1080);
  assert.equal(selectStreamByResolution(streams, '720p HD')?.resolutionHeight, 720);
  assert.equal(selectStreamByResolution(streams, '720p')?.resolutionHeight, 720);
});

test('Dolby Atmos profiles and cycling configure spatial EQ and dynamics compressor cleanly', () => {
  const cinema = getAtmosProfileConfig('cinema');
  assert.equal(isAtmosActive('cinema'), true);
  assert.ok(cinema.lowShelfGainDb > 0 && cinema.airGainDb > 0);
  assert.ok(cinema.spatialWidth > 0);

  const night = getAtmosProfileConfig('night');
  assert.equal(isAtmosActive('night'), true);
  assert.ok(night.compressorRatio > cinema.compressorRatio);

  const stereo = getAtmosProfileConfig('off');
  assert.equal(isAtmosActive('off'), false);
  assert.equal(stereo.spatialWidth, 0);

  assert.equal(nextAtmosMode('cinema'), 'night');
  assert.equal(nextAtmosMode('night'), 'off');
  assert.equal(nextAtmosMode('off'), 'cinema');
});

