// WebTorrent Service Worker for HTTP 206 Byte-Range P2P streaming in the browser
// Based on WebTorrent (MIT) lib/worker.js & lib/worker-server.js

const portTimeoutDuration = 5000;
let cancellable = false;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { url } = event.request;
  const scope = self.registration.scope;
  if (!url.includes(`${scope}webtorrent/`)) return;

  if (url.includes(`${scope}webtorrent/keepalive/`)) {
    event.respondWith(new Response());
    return;
  }

  if (url.includes(`${scope}webtorrent/cancel/`)) {
    event.respondWith(
      new Response(
        new ReadableStream({
          cancel() {
            cancellable = true;
          },
        })
      )
    );
    return;
  }

  event.respondWith(serveWebTorrentRequest(event));
});

async function serveWebTorrentRequest({ request }) {
  const { url, method, headers, destination } = request;
  const clientList = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });

  const [data, port] = await new Promise((resolve) => {
    for (const client of clientList) {
      const messageChannel = new MessageChannel();
      const { port1, port2 } = messageChannel;
      port1.onmessage = ({ data: msgData }) => {
        resolve([msgData, port1]);
      };
      client.postMessage(
        {
          url,
          method,
          headers: Object.fromEntries(headers.entries()),
          scope: self.registration.scope,
          destination,
          type: 'webtorrent',
        },
        [port2]
      );
    }
  });

  let timeOut = null;
  const cleanup = () => {
    try {
      port.postMessage(false);
    } catch {
      // ignore closed port
    }
    clearTimeout(timeOut);
    port.onmessage = null;
  };

  if (data.body !== 'STREAM') {
    cleanup();
    return new Response(data.body, data);
  }

  return new Response(
    new ReadableStream({
      pull(controller) {
        return new Promise((resolve) => {
          port.onmessage = ({ data: chunk }) => {
            if (chunk) {
              controller.enqueue(chunk);
            } else {
              cleanup();
              controller.close();
            }
            resolve();
          };
          if (!cancellable) {
            clearTimeout(timeOut);
            if (destination !== 'document') {
              timeOut = setTimeout(() => {
                cleanup();
                resolve();
              }, portTimeoutDuration);
            }
          }
          port.postMessage(true);
        });
      },
      cancel() {
        cleanup();
      },
    }),
    data
  );
}
