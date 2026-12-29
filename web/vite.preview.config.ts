import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Public pages with sample data and no API, for design review. Never a production build. */
export default defineConfig({
  root: path.resolve(__dirname, 'preview'),
  publicDir: path.resolve(__dirname, 'public'),
  envDir: path.resolve(__dirname, 'preview'),
  css: { postcss: __dirname },
  plugins: [react(), {
    name: 'noindex',
    closeBundle() {
      const out = path.resolve(__dirname, 'preview-dist');
      writeFileSync(path.join(out, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
      writeFileSync(path.join(out, '_redirects'), '/* /index.html 200\n');
      writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
    },
  }],
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify('https://preview.invalid'),
    'import.meta.env.VITE_DEFAULT_ORG_SLUG': JSON.stringify('preview'),
  },
  build: { outDir: path.resolve(__dirname, 'preview-dist'), emptyOutDir: true },
  server: { fs: { allow: [__dirname] } },
  optimizeDeps: { exclude: ['lucide-react'] },
});
