import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'webtorrent-browser-compat',
        enforce: 'pre' as const,
        resolveId(source: string, importer?: string) {
          if (
            importer?.includes('webtorrent') &&
            (source === './lib/conn-pool.js' || source === './lib/utp.cjs')
          ) {
            return path.resolve(__dirname, 'src/utils/nodeStub.ts');
          }
          return null;
        },
        transform(code: string, id: string) {
          if (
            id.includes('webtorrent/index.js') &&
            code.includes('ConnPool.UTP_SUPPORT')
          ) {
            return code.replace(
              'ConnPool.UTP_SUPPORT',
              '(ConnPool?.UTP_SUPPORT ?? false)'
            );
          }
          return null;
        },
      },
    ],
    resolve: {
      alias: [
        { find: '@', replacement: path.resolve(__dirname, '.') },
        { find: 'events', replacement: 'events' },
        { find: 'path', replacement: 'path-browserify' },
        {
          find: 'process',
          replacement: path.resolve(__dirname, 'src/utils/processPolyfill.ts'),
        },
        {
          find: './lib/conn-pool.js',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        {
          find: './lib/utp.cjs',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        {
          find: /.*webtorrent\/lib\/(conn-pool\.js|utp\.cjs)$/,
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        { find: 'fs', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'net', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'os', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'http', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'https', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'dgram', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        { find: 'crypto', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
        {
          find: 'querystring',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        {
          find: 'bittorrent-dht',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        {
          find: 'load-ip-set',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        {
          find: '@silentbot1/nat-api',
          replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts'),
        },
        { find: 'ut_pex', replacement: path.resolve(__dirname, 'src/utils/nodeStub.ts') },
      ],
    },
    define: {
      global: 'globalThis',
      'process.browser': 'true',
    },
    optimizeDeps: {
      exclude: ['node-datachannel', 'utp-native'],
      rolldownOptions: {
        plugins: [
          {
            name: 'webtorrent-browser-compat-opt',
            resolveId(source: string, importer?: string) {
              if (
                importer?.includes('webtorrent') &&
                (source === './lib/conn-pool.js' || source === './lib/utp.cjs')
              ) {
                return path.resolve(__dirname, 'src/utils/nodeStub.ts');
              }
              return null;
            },
            transform(code: string, id: string) {
              if (
                id.includes('webtorrent/index.js') &&
                code.includes('ConnPool.UTP_SUPPORT')
              ) {
                return code.replace(
                  'ConnPool.UTP_SUPPORT',
                  '(ConnPool?.UTP_SUPPORT ?? false)'
                );
              }
              return null;
            },
          },
        ],
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
