import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

// The plugin runs the room server (server/index.js) next to the game, both in development and when deployed.
export default defineConfig({ plugins: [cloudflare()] });
