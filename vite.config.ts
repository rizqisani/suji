import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'node:fs';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version),
    },
    plugins: [react(), tailwindcss(), {
      name: 'bundle-pdfjs-assets',
      apply: 'build',
      closeBundle() {
        for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
          fs.cpSync(path.resolve('node_modules/pdfjs-dist', folder), path.resolve('dist/pdfjs', folder), { recursive: true });
        }
      },
    }],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    optimizeDeps: {
      exclude: ['sharp'],
    },
    build: {
      rollupOptions: {
        external: ['sharp'],
      },
    },
  };
});
