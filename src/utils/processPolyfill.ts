import * as processFast from 'webtorrent/polyfills/process-fast.js';

const processShim = {
  ...processFast,
};

if (typeof globalThis !== 'undefined') {
  const g = globalThis as Record<string, unknown>;
  if (!g.process || typeof (g.process as { nextTick?: unknown }).nextTick !== 'function') {
    g.process = processShim;
  }
}

export * from 'webtorrent/polyfills/process-fast.js';
export default processShim;
