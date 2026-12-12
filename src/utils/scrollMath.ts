export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function computeDawnProgress(
  scrollY: number,
  scrollHeight: number,
  innerHeight: number
): number {
  const max = Math.max(1, scrollHeight - innerHeight);
  return clamp(scrollY / max, 0, 1);
}

export function computeRevealProgress(
  rectTop: number,
  rectHeight: number,
  innerHeight: number
): number {
  const span = Math.max(1, rectHeight - innerHeight);
  return clamp(-rectTop / span, 0, 1);
}

export function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

export function formatTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${minutes}:${pad2(seconds)}`;
}

export interface ParsedMediaTitle {
  title: string;
  subtitle: string;
}

export function parseMediaFilename(filename: string): ParsedMediaTitle {
  const cleanName = filename
    .replace(/\.(mkv|mp4|avi|mov|webm)$/i, '')
    .replace(/^www\.[^\s-]+\s*-\s*/i, '');

  const epMatch = cleanName.match(/^(.*?)[._\s-]+s(\d{1,2})e(\d{1,2})/i);
  if (epMatch) {
    const rawTitle = epMatch[1].replace(/[._]+/g, ' ').trim();
    const title = toTitleCase(rawTitle);
    const season = Number.parseInt(epMatch[2], 10);
    const episode = Number.parseInt(epMatch[3], 10);
    return { title, subtitle: `Season ${season}, episode ${episode}` };
  }

  const dvAtmos = /\b(2160p|4k)\b/i.test(cleanName) && /\b(dv|dolby\.?vision)\b/i.test(cleanName);
  const yearMatch = cleanName.match(/^(.*?)[._\s-(]+(19\d{2}|20\d{2})\b/);
  if (yearMatch) {
    const rawTitle = yearMatch[1].replace(/[._]+/g, ' ').trim();
    return {
      title: toTitleCase(rawTitle),
      subtitle: dvAtmos ? '4K Dolby Vision' : yearMatch[2],
    };
  }

  const stripped = cleanName
    .replace(/\b(2160p|1080p|720p|4k|dv|atmos|hdr10\+?|web-dl|hdrip|x265|x264|hevc|final)\b.*/i, '')
    .replace(/[._]+/g, ' ')
    .trim();

  return {
    title: toTitleCase(stripped || cleanName),
    subtitle: dvAtmos ? '4K Dolby Vision' : 'Matched file',
  };
}

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function formatPairingCode(digits: number): string {
  const bounded = Math.abs(Math.floor(digits)) % 1000000;
  const padded = String(bounded).padStart(6, '0');
  return `${padded.slice(0, 3)} ${padded.slice(3)}`;
}

export function nextPairingCode(currentCode: string): string {
  const numeric = Number.parseInt(currentCode.replace(/\s+/g, ''), 10);
  const base = Number.isNaN(numeric) ? 418207 : numeric;
  const next = (base * 137 + 91253) % 900000 + 100000;
  return formatPairingCode(next);
}
