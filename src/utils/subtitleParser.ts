export interface SubtitleCue {
  id: number;
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export function parseSrtTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number.parseFloat(parts[0]) || 0;
    const m = Number.parseFloat(parts[1]) || 0;
    const s = Number.parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number.parseFloat(parts[0]) || 0;
    const s = Number.parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  return Number.parseFloat(cleaned) || 0;
}

export function parseSubtitles(content: string): SubtitleCue[] {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const body = normalized.startsWith('WEBVTT')
    ? normalized.replace(/^WEBVTT[^\n]*\n+/, '')
    : normalized;

  const blocks = body.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx === -1) continue;

    const [startRaw, endRaw] = lines[timingLineIdx].split('-->');
    if (!startRaw || !endRaw) continue;

    const startSeconds = parseSrtTimestamp(startRaw);
    const endSeconds = parseSrtTimestamp(endRaw.trim().split(/\s+/)[0]);
    const text = lines
      .slice(timingLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '');

    if (text && endSeconds >= startSeconds) {
      cues.push({
        id: cues.length + 1,
        startSeconds,
        endSeconds,
        text,
      });
    }
  }

  return cues;
}

export function findActiveCue(
  cues: SubtitleCue[],
  currentSeconds: number
): SubtitleCue | null {
  for (const cue of cues) {
    if (currentSeconds >= cue.startSeconds && currentSeconds <= cue.endSeconds) {
      return cue;
    }
  }
  return null;
}
