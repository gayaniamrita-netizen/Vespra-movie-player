export type AtmosMode = 'cinema' | 'night' | 'off';

export interface AtmosProfileConfig {
  mode: AtmosMode;
  label: string;
  badgeText: string;
  description: string;
  lowShelfGainDb: number;
  presenceGainDb: number;
  airGainDb: number;
  spatialWidth: number;
  compressorThresholdDb: number;
  compressorRatio: number;
}

const ATMOS_PROFILES: Record<AtmosMode, AtmosProfileConfig> = {
  cinema: {
    mode: 'cinema',
    label: 'Dolby Atmos Cinema',
    badgeText: 'Dolby Atmos · Cinema',
    description: 'Expanded spatial soundstage, deep LFE sub-bass, and crisp height detail.',
    lowShelfGainDb: 4.5,
    presenceGainDb: 2.5,
    airGainDb: 3.5,
    spatialWidth: 0.012,
    compressorThresholdDb: -18,
    compressorRatio: 3.2,
  },
  night: {
    mode: 'night',
    label: 'Dolby Atmos Night',
    badgeText: 'Dolby Atmos · Night',
    description: 'Balanced late-night dynamic range with lifted vocal clarity.',
    lowShelfGainDb: 1.5,
    presenceGainDb: 4.0,
    airGainDb: 2.0,
    spatialWidth: 0.008,
    compressorThresholdDb: -26,
    compressorRatio: 6.0,
  },
  off: {
    mode: 'off',
    label: 'Standard Stereo',
    badgeText: 'Stereo 2.0',
    description: 'Unprocessed direct stereo output.',
    lowShelfGainDb: 0,
    presenceGainDb: 0,
    airGainDb: 0,
    spatialWidth: 0,
    compressorThresholdDb: 0,
    compressorRatio: 1,
  },
};

export function getAtmosProfileConfig(mode: AtmosMode): AtmosProfileConfig {
  return ATMOS_PROFILES[mode] ?? ATMOS_PROFILES.cinema;
}

export function isAtmosActive(mode: AtmosMode): boolean {
  return mode !== 'off';
}

export function nextAtmosMode(current: AtmosMode): AtmosMode {
  if (current === 'cinema') return 'night';
  if (current === 'night') return 'off';
  return 'cinema';
}

interface AtmosGraph {
  ctx: AudioContext;
  lowShelf: BiquadFilterNode;
  presencePeak: BiquadFilterNode;
  highShelf: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  widenerDelay: DelayNode;
  widenerGain: GainNode;
}

const elementGraphMap = new WeakMap<HTMLVideoElement, AtmosGraph>();

function getOrCreateAtmosGraph(videoEl: HTMLVideoElement): AtmosGraph | null {
  const existing = elementGraphMap.get(videoEl);
  if (existing) return existing;

  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(videoEl);

    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 85;

    const presencePeak = ctx.createBiquadFilter();
    presencePeak.type = 'peaking';
    presencePeak.frequency.value = 2800;
    presencePeak.Q.value = 1.1;

    const highShelf = ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 10500;

    const compressor = ctx.createDynamicsCompressor();
    compressor.knee.value = 18;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.22;

    // Subtle stereo spatial ambiance branch
    const widenerDelay = ctx.createDelay(0.05);
    const widenerFilter = ctx.createBiquadFilter();
    widenerFilter.type = 'bandpass';
    widenerFilter.frequency.value = 1800;
    widenerFilter.Q.value = 0.7;
    const widenerGain = ctx.createGain();

    source.connect(lowShelf);
    lowShelf.connect(presencePeak);
    presencePeak.connect(highShelf);
    highShelf.connect(compressor);
    compressor.connect(ctx.destination);

    // Parallel spatial Atmos halo
    highShelf.connect(widenerDelay);
    widenerDelay.connect(widenerFilter);
    widenerFilter.connect(widenerGain);
    widenerGain.connect(compressor);

    const graph: AtmosGraph = {
      ctx,
      lowShelf,
      presencePeak,
      highShelf,
      compressor,
      widenerDelay,
      widenerGain,
    };
    elementGraphMap.set(videoEl, graph);
    return graph;
  } catch {
    return null;
  }
}

export function applyDolbyAtmosToVideo(
  videoEl: HTMLVideoElement | null,
  mode: AtmosMode
): boolean {
  if (!videoEl) return false;
  const graph = getOrCreateAtmosGraph(videoEl);
  if (!graph) return false;

  const profile = getAtmosProfileConfig(mode);
  const now = graph.ctx.currentTime;

  if (graph.ctx.state === 'suspended') {
    graph.ctx.resume().catch(() => {});
  }

  graph.lowShelf.gain.setTargetAtTime(profile.lowShelfGainDb, now, 0.05);
  graph.presencePeak.gain.setTargetAtTime(profile.presenceGainDb, now, 0.05);
  graph.highShelf.gain.setTargetAtTime(profile.airGainDb, now, 0.05);
  graph.compressor.threshold.setTargetAtTime(profile.compressorThresholdDb, now, 0.05);
  graph.compressor.ratio.setTargetAtTime(profile.compressorRatio, now, 0.05);
  graph.widenerDelay.delayTime.setTargetAtTime(
    Math.max(0.001, profile.spatialWidth),
    now,
    0.05
  );
  graph.widenerGain.gain.setTargetAtTime(
    profile.spatialWidth > 0 ? 0.14 : 0,
    now,
    0.05
  );

  return true;
}
