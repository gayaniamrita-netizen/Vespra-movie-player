import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isVideoFilename,
  pickBestTorrentFileIndex,
} from './webtorrentClient.ts';

test('isVideoFilename identifies playable browser/container video extensions', () => {
  assert.equal(isVideoFilename('Dune.Part.Two.2024.1080p.mp4'), true);
  assert.equal(isVideoFilename('Severance.S01E01.2160p.mkv'), true);
  assert.equal(isVideoFilename('sample.webm'), true);
  assert.equal(isVideoFilename('poster.jpg'), false);
  assert.equal(isVideoFilename('README.txt'), false);
});

test('pickBestTorrentFileIndex selects preferred resolution and skips samples/subtitles', () => {
  const files = [
    { name: 'README.txt', length: 1024 },
    { name: 'Movie.2024.sample.mp4', length: 20_000_000 },
    { name: 'Movie.2024.720p.mp4', length: 800_000_000 },
    { name: 'Movie.2024.1080p.mp4', length: 1_800_000_000 },
    { name: 'Movie.2024.2160p.4K.mp4', length: 4_500_000_000 },
  ];

  assert.equal(pickBestTorrentFileIndex(files, '720p HD'), 2);
  assert.equal(pickBestTorrentFileIndex(files, '1080p Full HD'), 3);
  assert.equal(pickBestTorrentFileIndex(files, '2160p 4K'), 4);
  assert.equal(pickBestTorrentFileIndex(files, 'Auto'), 4);
});
