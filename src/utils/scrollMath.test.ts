import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  computeDawnProgress,
  computeRevealProgress,
  formatPairingCode,
  formatTimecode,
  nextPairingCode,
  parseMediaFilename,
  wrapIndex,
} from './scrollMath';

test('clamp restricts numbers within bounds and handles NaN', () => {
  assert.equal(clamp(0.5, 0, 1), 0.5);
  assert.equal(clamp(-2, 0, 1), 0);
  assert.equal(clamp(4, 0, 1), 1);
  assert.equal(clamp(Number.NaN, 0, 1), 0);
});

test('computeDawnProgress tracks scroll fraction safely', () => {
  assert.equal(computeDawnProgress(0, 3000, 1000), 0);
  assert.equal(computeDawnProgress(1000, 3000, 1000), 0.5);
  assert.equal(computeDawnProgress(2500, 3000, 1000), 1);
  assert.equal(computeDawnProgress(100, 800, 900), 1);
});

test('computeRevealProgress calculates iris expansion progress from sticky container top', () => {
  assert.equal(computeRevealProgress(200, 2000, 1000), 0);
  assert.equal(computeRevealProgress(0, 2000, 1000), 0);
  assert.equal(computeRevealProgress(-500, 2000, 1000), 0.5);
  assert.equal(computeRevealProgress(-1200, 2000, 1000), 1);
});

test('wrapIndex cycles cleanly forward and backward', () => {
  assert.equal(wrapIndex(0, 4), 0);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(-5, 4), 3);
  assert.equal(wrapIndex(2, 0), 0);
});

test('formatTimecode formats seconds into H:MM:SS or M:SS', () => {
  assert.equal(formatTimecode(0), '0:00');
  assert.equal(formatTimecode(65), '1:05');
  assert.equal(formatTimecode(3492), '58:12');
  assert.equal(formatTimecode(6870), '1:54:30');
});

test('parseMediaFilename extracts clean titles, years, episodes, and 4K Dolby Vision', () => {
  assert.deepEqual(
    parseMediaFilename('The.Long.Tide.2024.1080p.WEB-DL.x265-GRP.mkv'),
    { title: 'The Long Tide', subtitle: '2024' }
  );
  assert.deepEqual(
    parseMediaFilename('www.site.cz - Kandy Rain (2023) HDRip.mp4'),
    { title: 'Kandy Rain', subtitle: '2023' }
  );
  assert.deepEqual(
    parseMediaFilename('neon_orchard_s01e04_final_FINAL.mkv'),
    { title: 'Neon Orchard', subtitle: 'Season 1, episode 4' }
  );
  assert.deepEqual(
    parseMediaFilename('Ninth.Harbour.2025.2160p.DV.Atmos.mkv'),
    { title: 'Ninth Harbour', subtitle: '4K Dolby Vision' }
  );
});

test('pairing code helpers format and rotate 6-digit spaced codes', () => {
  assert.equal(formatPairingCode(418207), '418 207');
  assert.equal(formatPairingCode(7), '000 007');
  const rotated = nextPairingCode('418 207');
  assert.match(rotated, /^\d{3} \d{3}$/);
  assert.notEqual(rotated, '418 207');
});
