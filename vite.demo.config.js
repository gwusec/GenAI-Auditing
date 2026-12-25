// The guided example as a static page: `npm run build:demo` writes build-demo/.
//
// Copy the folder's contents to any static host (GitHub Pages, for example); its
// links are relative, so it can live under any path. Set REACT_APP_LIVE_DEMO_URL to
// link the optional live chat to another deployment, or to nothing to leave it out.

import { renameSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  envPrefix: 'REACT_APP_',
  plugins: [
    react({ include: /\.(jsx?|tsx?)$/ }),
    // Hosts serve a folder's index.html.
    { name: 'demo-index', closeBundle() { renameSync('build-demo/demo.html', 'build-demo/index.html'); } },
  ],
  // JSX in .js files, as in the app build (vite.config.js).
  esbuild: { loader: 'jsx', include: /src\/.*\.jsx?$/, exclude: [] },
  build: { outDir: 'build-demo', copyPublicDir: false, rollupOptions: { input: 'demo.html' } },
});
