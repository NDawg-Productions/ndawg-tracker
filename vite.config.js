import { copyFileSync, mkdirSync } from 'node:fs';
import { defineConfig } from 'vite';

function copyFactorData() {
  return {
    name: 'copy-factor-data',
    closeBundle() {
      mkdirSync('site-dist/data', { recursive: true });
      copyFileSync('data/factor-meals.json', 'site-dist/data/factor-meals.json');
      mkdirSync('public/data', { recursive: true });
      copyFileSync('data/factor-meals.json', 'public/data/factor-meals.json');
    },
    configureServer() {
      mkdirSync('public/data', { recursive: true });
      copyFileSync('data/factor-meals.json', 'public/data/factor-meals.json');
    }
  };
}

export default defineConfig({
  base: '/ndawg-tracker/',
  publicDir: 'public',
  plugins: [copyFactorData()],
  build: {
    outDir: 'site-dist',
    emptyOutDir: true,
    assetsInlineLimit: 0
  }
});
