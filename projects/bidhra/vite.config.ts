import { defineConfig } from 'vite';

// The Vite root is `src/` (so the published page, built files and PWA files can
// live together in the project root next to the source). The build goes to
// `dist/`, and `scripts/publish.mjs` copies it into the project root.
export default defineConfig({
  root: 'src',
  base: './',
  publicDir: '../public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        // Small, readable chunks instead of one big bundle: rules, game
        // content, art, audio and the UI shell each get their own file.
        advancedChunks: {
          groups: [
            { name: 'content', test: /[\\/]src[\\/]rules[\\/]content\.ts$/ },
            { name: 'rules', test: /[\\/]src[\\/]rules[\\/]/ },
            { name: 'plants', test: /[\\/]src[\\/]art[\\/]plants\.ts$/ },
            { name: 'art', test: /[\\/]src[\\/]art[\\/]/ },
            { name: 'audio', test: /[\\/]src[\\/]audio\.ts$/ },
            { name: 'ui', test: /[\\/]src[\\/]ui[\\/]/ },
          ],
        },
      },
    },
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
