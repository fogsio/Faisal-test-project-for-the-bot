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
    rollupOptions: {
      output: {
        // Split the pure logic from the UI controller so the published files
        // stay small and cacheable.
        manualChunks(id: string) {
          if (id.includes('/src/lib/providers')) return 'lib-providers';
          if (id.includes('/src/lib/translate')) return 'lib-translate';
          if (id.includes('/src/lib/history')) return 'lib-history';
          if (id.includes('/src/lib/')) return 'lib-core';
          if (id.includes('/src/ui/gallery')) return 'ui-gallery';
          if (id.includes('/src/ui/compose')) return 'ui-compose';
          if (id.includes('/src/ui/')) return 'ui';
          return undefined;
        },
      },
    },
  },
});
