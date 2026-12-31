import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    // The first part of the address. The whole address stays out of this repository, because everyone who has it can use up the free limit.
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
