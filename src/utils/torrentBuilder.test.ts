import test from 'node:test';
import assert from 'node:assert/strict';
import { bencode, buildWebSeedTorrent } from './torrentBuilder';
import {
  extractArchiveTorrent,
  isAllowedRemoteMediaUrl,
  isExactTitleMatch,
  normalizeArchiveFilesToStreams,
  pickBestItunesMovie,
  pickBestTvmazeShow,
} from './metadataResolvers';
import {
  buildReleaseTorrentFilename,
  formatShortHash,
  parseMagnetUri,
  unwrapStreamTargetUrl,
} from './magnetEngine';

test('bencode encodes integers, strings, lists, and sorted dictionaries per BEP-3', () => {
  assert.equal(bencode(42).toString('utf8'), 'i42e');
  assert.equal(bencode('vespera').toString('utf8'), '7:vespera');
  assert.equal(bencode(['a', 1]).toString('utf8'), 'l1:ai1ee');
  assert.equal(bencode({ z: 1, a: 'ok' }).toString('utf8'), 'd1:a2:ok1:zi1ee');
});

test('buildWebSeedTorrent produces valid infoHash, magnetUri, and BEP-19 url-list', () => {
  const res = buildWebSeedTorrent({
    name: 'Sintel.1080p.mp4',
    lengthBytes: 10_485_760,
    webSeedUrl: 'https://example.com/api/download/stream?url=test',
  });
  assert.equal(res.infoHash.length, 40);
  assert.match(res.magnetUri, /^magnet:\?xt=urn:btih:[a-f0-9]{40}/);
  assert.ok(res.magnetUri.includes('&ws=https%3A%2F%2Fexample.com'));
  assert.ok(res.torrentBuffer.toString('utf8').includes('8:url-list'));
  assert.equal(res.filename, 'Sintel.1080p.mp4.torrent');
});

test('normalizeArchiveFilesToStreams groups resolutions descending and excludes thumbs', () => {
  const streams = normalizeArchiveFilesToStreams(
    [
      { name: 'film.thumbs/0001.jpg', format: 'Thumbnail' },
      { name: 'film_512kb.mp4', height: '240', size: '1000000' },
      { name: 'film_720p.mp4', height: '480', size: '2000000' },
      { name: 'film_1080p.mp4', height: '480', size: '3000000' },
      { name: 'sintel-2048-stereo.mp4', height: '872', size: '5000000' },
    ],
    'TestItem'
  );
  assert.equal(streams[0].label, '2160p 4K');
  assert.equal(streams[1].label, '1080p Full HD');
  assert.equal(streams[2].label, '720p HD');
  assert.equal(streams[3].label, '240p');
  assert.equal(streams.length, 4);
});

test('extractArchiveTorrent finds archive torrent file cleanly', () => {
  const tor = extractArchiveTorrent(
    [
      { name: 'Sintel_archive.torrent', format: 'Archive BitTorrent', size: '37658' },
      { name: 'Sintel.mp4', format: 'MPEG4' },
    ],
    'Sintel'
  );
  assert.ok(tor);
  assert.equal(tor.filename, 'Sintel_archive.torrent');
  assert.equal(tor.sizeBytes, 37658);
  assert.equal(
    tor.torrentUrl,
    'https://archive.org/download/Sintel/Sintel_archive.torrent'
  );
});

test('pickBestItunesMovie and pickBestTvmazeShow upgrade poster quality and strip HTML', () => {
  const movie = pickBestItunesMovie(
    [
      {
        trackName: 'Interstellar',
        releaseDate: '2014-11-07T08:00:00Z',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
        artistName: 'Christopher Nolan',
      },
    ],
    'Interstellar',
    2014
  );
  assert.ok(movie);
  assert.ok(movie.posterUrl.endsWith('/600x900bb.jpg'));

  const show = pickBestTvmazeShow(
    [
      {
        score: 0.9,
        show: {
          id: 335,
          name: 'Sherlock',
          premiered: '2010-07-25',
          genres: ['Drama', 'Mystery'],
          rating: { average: 8.9 },
          summary: '<p>A modern update finds <b>Sherlock Holmes</b> in London.</p>',
          image: { original: 'https://static.tvmaze.com/uploads/images/original_untouched/0/1.jpg' },
        },
      },
    ],
    'Sherlock'
  );
  assert.ok(show);
  assert.equal(show.year, 2010);
  assert.equal(show.synopsis, 'A modern update finds Sherlock Holmes in London.');
});

test('isAllowedRemoteMediaUrl rejects private networks and non-https hosts', () => {
  assert.equal(isAllowedRemoteMediaUrl('http://127.0.0.1:3000/secret'), false);
  assert.equal(isAllowedRemoteMediaUrl('https://169.254.169.254/latest'), false);
  assert.equal(isAllowedRemoteMediaUrl('https://evil.example.com/file.mp4'), false);
  assert.equal(
    isAllowedRemoteMediaUrl('https://archive.org/download/Sintel/Sintel_archive.torrent'),
    true
  );
  assert.equal(
    isAllowedRemoteMediaUrl('https://static.tvmaze.com/uploads/images/1.jpg'),
    true
  );
});

import { planByteRanges } from './fastDownloader';
import { formatBytesHuman, selectStreamByResolution } from './libraryEngine';

test('planByteRanges splits payload evenly without gaps or overlaps', () => {
  const ranges = planByteRanges(1000, 6);
  assert.equal(ranges.length, 6);
  assert.equal(ranges[0].start, 0);
  assert.equal(ranges[ranges.length - 1].end, 999);
  for (let i = 1; i < ranges.length; i++) {
    assert.equal(ranges[i].start, ranges[i - 1].end + 1);
  }
  assert.equal(formatBytesHuman(1048576), '1.0 MB');
});

import { pickBestWikipediaPoster, titlesMatchClosely } from './metadataResolvers';

test('selectStreamByResolution picks 1080p for Auto or exact preferred tier', () => {
  const streams = [
    { label: '480p SD', resolutionHeight: 480, url: 'https://a/480.mp4', format: 'MP4' },
    { label: '2160p 4K', resolutionHeight: 2160, url: 'https://a/4k.mp4', format: 'MP4' },
    { label: '1080p Full HD', resolutionHeight: 1080, url: 'https://a/1080.mp4', format: 'MP4' },
  ];
  assert.equal(selectStreamByResolution(streams, 'Auto')?.label, '1080p Full HD');
  assert.equal(selectStreamByResolution(streams, '2160p 4K')?.label, '2160p 4K');
});

test('titlesMatchClosely rejects unrelated titles and accepts exact film matches', () => {
  assert.equal(titlesMatchClosely('Interstellar (film)', 'Interstellar'), true);
  assert.equal(titlesMatchClosely('The Order (2024 film)', 'The Long Tide'), false);
  const wiki = pickBestWikipediaPoster(
    {
      '1': { title: 'The Order (2024 film)', thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' } },
    },
    'The Long Tide'
  );
  assert.equal(wiki, null);
});

test('parseMagnetUri extracts 40-char/32-char infoHash, dn, tr, ws WebSeeds, and xl length', () => {
  const magnet =
    'magnet:?xt=urn:btih:0123456789ABCDEF0123456789ABCDEF01234567&dn=Tears.Of.Steel.2160p&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&ws=https%3A%2F%2Farchive.org%2Fdownload%2FTearsOfSteel%2FTearsOfSteel_800p.mp4&xl=247000000';
  const parsed = parseMagnetUri(magnet);
  assert.ok(parsed);
  assert.equal(parsed.infoHash, '0123456789abcdef0123456789abcdef01234567');
  assert.equal(parsed.displayName, 'Tears.Of.Steel.2160p');
  assert.deepEqual(parsed.trackers, ['wss://tracker.openwebtorrent.com']);
  assert.deepEqual(parsed.webSeeds, [
    'https://archive.org/download/TearsOfSteel/TearsOfSteel_800p.mp4',
  ]);
  assert.equal(parsed.exactLength, 247000000);
  assert.equal(parseMagnetUri('https://not-a-magnet.org'), null);
  assert.equal(parseMagnetUri('magnet:?dn=NoHash'), null);
});

test('unwrapStreamTargetUrl, formatShortHash, and buildReleaseTorrentFilename behave consistently', () => {
  assert.equal(
    unwrapStreamTargetUrl(
      '/api/download/stream?url=https%3A%2F%2Farchive.org%2Fdownload%2FSintel%2FSintel.mp4'
    ),
    'https://archive.org/download/Sintel/Sintel.mp4'
  );
  assert.equal(
    formatShortHash('0123456789abcdef0123456789abcdef01234567'),
    '012345…4567'
  );
  assert.equal(
    buildReleaseTorrentFilename('Dexter: Resurrection', 2025, '2160p 4K', {
      season: 1,
      episode: 2,
    }),
    'Dexter.Resurrection.S01E02.2160p.4K.Dolby.Atmos.mp4'
  );
});

test('isExactTitleMatch matches exact titles and episodes while rejecting wrong films', () => {
  assert.equal(
    isExactTitleMatch('Dune.Part.Two.2024.2160p.Dolby.Atmos.mp4', 'Dune: Part Two', 2024, 2024),
    true
  );
  assert.equal(
    isExactTitleMatch('Tears.of.Steel.2012.1080p.mp4', 'Avengers: Doomsday', 2012, 2026),
    false
  );
  assert.equal(
    isExactTitleMatch('Dune.2021.1080p.mp4', 'Dune: Part Two', 2021, 2024),
    false
  );
  assert.equal(
    isExactTitleMatch(
      'Dexter.Resurrection.S01E02.1080p.mkv',
      'Dexter: Resurrection',
      2025,
      2025,
      { season: 1, episode: 2 }
    ),
    true
  );
  assert.equal(
    isExactTitleMatch(
      'Dexter.Resurrection.S01E03.1080p.mkv',
      'Dexter: Resurrection',
      2025,
      2025,
      { season: 1, episode: 2 }
    ),
    false
  );
});
