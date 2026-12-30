import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    // The first part of the address: https://kestrel-ridge-gt.<your-subdomain>.workers.dev
    name: 'kestrel-ridge-gt',
    compatibilityDate: '2026-12-01',
    entrypoint: './server/index.js',
    assets: { runWorkerFirst: ['/api/*'] },
    // Each room is one Durable Object. The free plan needs the sqlite kind.
    exports: { RaceRoom: exports.durableObject({ storage: 'sqlite' }) },
    // One network can make ten new rooms a minute.
    env: { NEW_ROOM: bindings.rateLimit({ namespace: '4194', simple: { limit: 10, period: 60 } }) },
    observability: { enabled: true },
    previewUrls: false,
  },
});
