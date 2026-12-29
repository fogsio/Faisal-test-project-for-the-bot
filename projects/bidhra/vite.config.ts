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
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
