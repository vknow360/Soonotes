import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
export default defineConfig({ plugins: [svelte()], base: './', optimizeDeps: { include: ['pdfjs-dist/build/pdf.mjs'] }, build: { target: 'es2022' }, worker: { format: 'es' } });
