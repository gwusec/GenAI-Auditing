// The npm package's build: `npm run build:lib` writes dist/.
//
//   dist/layaudit.js   ES module exporting LayAuditApp and createLayAuditConfig (src/lib.js)
//   dist/layaudit.css  the compiled Tailwind + component styles (decision D1: hosts
//                    import one stylesheet and need no Tailwind of their own)
//
// React and every other dependency stay external: the host's bundler installs
// them from this package's package.json. Settings come from the host as props
// (LayAuditApp `config`), so nothing from .env is read here.

import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.peerDependencies || {})];
// A dependency's stylesheet (e.g. SurveyJS's) is bundled into dist/layaudit.css.
const isExternal = (id) => !id.endsWith('.css') && external.some((name) => id === name || id.startsWith(`${name}/`));

export default defineConfig({
  plugins: [react({ include: /\.(jsx?|tsx?)$/ })],
  // JSX in .js files, as in the app build (vite.config.js).
  esbuild: { loader: 'jsx', include: /src\/.*\.jsx?$/, exclude: [] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    copyPublicDir: false,
    sourcemap: true,
    lib: {
      entry: 'src/lib.js',
      formats: ['es'],
      fileName: () => 'layaudit.js',
      cssFileName: 'layaudit',
    },
    rollupOptions: { external: isExternal },
  },
});
