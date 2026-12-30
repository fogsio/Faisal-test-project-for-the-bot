import { defineConfig } from 'vite';

// Source lives in src/. The build writes index.html + assets/ back into this
// folder (projects/lawha/) so GitHub Pages can serve it with relative paths.
export default defineConfig({
  root: 'src',
  base: './',
  publicDir: '../public',
  build: {
    outDir: '..',
    // Never empty projects/lawha/ itself: src/, public/, tests/ live there.
    emptyOutDir: false,
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
  },
});
