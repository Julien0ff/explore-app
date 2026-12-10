/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cpSync, existsSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Ressources de pdf.js (polices standard, décodeurs wasm, profil ICC) servies sous ./pdfjs/. */
function pdfjsAssets(): Plugin {
  const from = 'node_modules/pdfjs-dist';
  return {
    name: 'explore-pdfjs-assets',
    buildStart() {
      for (const dir of ['standard_fonts', 'wasm', 'iccs']) {
        if (existsSync(`${from}/${dir}`)) cpSync(`${from}/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  base: './',
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    outDir: 'dist',
    target: 'es2022',
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 3002,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  test: {
    environment: 'jsdom',
    include: ['src/app/**/*.test.ts', 'website/netlify/**/*.test.mjs'],
  },
});
