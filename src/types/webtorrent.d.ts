declare module 'webtorrent' {
  import type EventEmitter from 'events';

  export interface WebTorrentFile {
    name: string;
    path: string;
    length: number;
    size: number;
    type: string;
    downloaded: number;
    progress: number;
    done: boolean;
    readonly streamURL: string;
    select(priority?: number): void;
    deselect(): void;
    streamTo(elem: HTMLMediaElement): HTMLMediaElement;
    blob(opts?: { start?: number; end?: number }): Promise<Blob>;
    arrayBuffer(opts?: { start?: number; end?: number }): Promise<ArrayBuffer>;
  }

  export interface WebTorrentTorrent extends EventEmitter {
    infoHash: string;
    name: string;
    magnetURI: string;
    torrentFile: Uint8Array;
    length: number;
    downloaded: number;
    uploaded: number;
    downloadSpeed: number;
    uploadSpeed: number;
    progress: number;
    ratio: number;
    numPeers: number;
    timeRemaining: number;
    ready: boolean;
    done: boolean;
    destroyed: boolean;
    files: WebTorrentFile[];
    destroy(opts?: { destroyStore?: boolean }, cb?: () => void): void;
    pause(): void;
    resume(): void;
    addWebSeed(url: string): void;
  }

  export interface WebTorrentOptions {
    peerId?: string | Uint8Array;
    nodeId?: string | Uint8Array;
    tracker?: boolean | Record<string, unknown>;
    dht?: boolean | Record<string, unknown>;
    lsd?: boolean;
    utPex?: boolean;
    webSeeds?: boolean;
    maxConns?: number;
    downloadLimit?: number;
    uploadLimit?: number;
  }

  export default class WebTorrent extends EventEmitter {
    constructor(opts?: WebTorrentOptions);
    readonly torrents: WebTorrentTorrent[];
    readonly downloadSpeed: number;
    readonly uploadSpeed: number;
    readonly progress: number;
    readonly ratio: number;
    readonly ready: boolean;
    readonly destroyed: boolean;
    _server?: unknown;
    createServer(
      options?: { controller?: ServiceWorkerRegistration; origin?: string | false },
      force?: 'browser' | 'node'
    ): {
      pathname?: string;
      close(cb?: () => void): void;
      destroy(cb?: () => void): void;
    };
    add(
      torrentId: string | Uint8Array | File | Record<string, unknown>,
      opts?: Record<string, unknown>,
      ontorrent?: (torrent: WebTorrentTorrent) => void
    ): WebTorrentTorrent;
    seed(
      input: File | File[] | FileList,
      opts?: Record<string, unknown>,
      onseed?: (torrent: WebTorrentTorrent) => void
    ): WebTorrentTorrent;
    get(torrentId: string | WebTorrentTorrent): Promise<WebTorrentTorrent | null>;
    remove(
      torrentId: string | WebTorrentTorrent,
      opts?: { destroyStore?: boolean },
      cb?: () => void
    ): void;
    destroy(cb?: () => void): void;
  }
}

declare module 'webtorrent/polyfills/process-fast.js' {
  export const title: string;
  export const browser: boolean;
  export const env: Record<string, string | undefined>;
  export const argv: string[];
  export const version: string;
  export const versions: Record<string, string>;
  export function nextTick(fn: (...args: unknown[]) => void, ...args: unknown[]): void;
  export function cwd(): string;
}

