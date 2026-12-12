export interface ByteRangeChunk {
  index: number;
  start: number;
  end: number;
}

export interface FastDownloadProgress {
  status: 'probing' | 'downloading' | 'assembling' | 'done' | 'error' | 'cancelled';
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  threads: number;
  chunkProgress: number[];
  errorMessage?: string;
}

export function planByteRanges(totalBytes: number, segments: number): ByteRangeChunk[] {
  if (totalBytes <= 0 || segments <= 0) return [];
  const safeSegments = Math.min(Math.max(1, Math.trunc(segments)), totalBytes);
  const chunkSize = Math.ceil(totalBytes / safeSegments);
  const ranges: ByteRangeChunk[] = [];
  for (let i = 0; i < safeSegments; i++) {
    const start = i * chunkSize;
    if (start >= totalBytes) break;
    const end = Math.min(totalBytes - 1, start + chunkSize - 1);
    ranges.push({ index: i, start, end });
  }
  return ranges;
}

export async function runFastMultiStreamDownload(options: {
  sourceUrl: string;
  filename: string;
  threads?: number;
  signal?: AbortSignal;
  onProgress: (progress: FastDownloadProgress) => void;
}): Promise<void> {
  const { sourceUrl, filename, threads = 6, signal, onProgress } = options;

  onProgress({
    status: 'probing',
    downloadedBytes: 0,
    totalBytes: 0,
    speedBytesPerSec: 0,
    threads,
    chunkProgress: [],
  });

  const probeRes = await fetch(
    `/api/download/probe?url=${encodeURIComponent(sourceUrl)}`,
    { signal }
  );
  if (!probeRes.ok) {
    throw new Error('Failed to probe media stream for fast download.');
  }

  const probe = (await probeRes.json()) as {
    totalBytes: number;
    acceptRanges: boolean;
    contentType: string;
  };

  // Cap single-tab Blob assembly at 350 MB to keep browser memory safe; fall back to native stream download for huge 4K MKVs
  const MAX_IN_MEMORY_BLOB = 350 * 1024 * 1024;
  if (!probe.acceptRanges || probe.totalBytes <= 0 || probe.totalBytes > MAX_IN_MEMORY_BLOB) {
    // Trigger browser's native high-speed attachment stream
    const a = document.createElement('a');
    a.href = `/api/download/stream?url=${encodeURIComponent(sourceUrl)}&filename=${encodeURIComponent(
      filename
    )}&download=1`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onProgress({
      status: 'done',
      downloadedBytes: probe.totalBytes || 1,
      totalBytes: probe.totalBytes || 1,
      speedBytesPerSec: 0,
      threads: 1,
      chunkProgress: [100],
    });
    return;
  }

  const ranges = planByteRanges(probe.totalBytes, threads);
  const chunkProgress = new Array<number>(ranges.length).fill(0);
  const chunkBytes = new Array<number>(ranges.length).fill(0);
  const buffers: Uint8Array[] = new Array(ranges.length);
  const startedAt = performance.now();

  const reportTick = () => {
    const totalDone = chunkBytes.reduce((acc, b) => acc + b, 0);
    const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
    onProgress({
      status: 'downloading',
      downloadedBytes: totalDone,
      totalBytes: probe.totalBytes,
      speedBytesPerSec: totalDone / elapsedSec,
      threads: ranges.length,
      chunkProgress: [...chunkProgress],
    });
  };

  await Promise.all(
    ranges.map(async (chunk) => {
      const expectedLen = chunk.end - chunk.start + 1;
      const res = await fetch(
        `/api/download/stream?url=${encodeURIComponent(sourceUrl)}&filename=${encodeURIComponent(
          filename
        )}`,
        {
          headers: { Range: `bytes=${chunk.start}-${chunk.end}` },
          signal,
        }
      );

      if (!res.ok && res.status !== 206) {
        throw new Error(`Segment ${chunk.index + 1} failed (${res.status})`);
      }

      if (!res.body) {
        const ab = await res.arrayBuffer();
        buffers[chunk.index] = new Uint8Array(ab);
        chunkBytes[chunk.index] = ab.byteLength;
        chunkProgress[chunk.index] = 100;
        reportTick();
        return;
      }

      const reader = res.body.getReader();
      const parts: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          received += value.byteLength;
          chunkBytes[chunk.index] = received;
          chunkProgress[chunk.index] = Math.min(
            100,
            Math.round((received / expectedLen) * 100)
          );
          reportTick();
        }
      }

      const merged = new Uint8Array(received);
      let offset = 0;
      for (const p of parts) {
        merged.set(p, offset);
        offset += p.byteLength;
      }
      buffers[chunk.index] = merged;
      chunkProgress[chunk.index] = 100;
      reportTick();
    })
  );

  onProgress({
    status: 'assembling',
    downloadedBytes: probe.totalBytes,
    totalBytes: probe.totalBytes,
    speedBytesPerSec:
      probe.totalBytes / Math.max(0.1, (performance.now() - startedAt) / 1000),
    threads: ranges.length,
    chunkProgress: ranges.map(() => 100),
  });

  const blob = new Blob(buffers as BlobPart[], {
    type: probe.contentType || 'video/mp4',
  });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);

  onProgress({
    status: 'done',
    downloadedBytes: probe.totalBytes,
    totalBytes: probe.totalBytes,
    speedBytesPerSec:
      probe.totalBytes / Math.max(0.1, (performance.now() - startedAt) / 1000),
    threads: ranges.length,
    chunkProgress: ranges.map(() => 100),
  });
}
