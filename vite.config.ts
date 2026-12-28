import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { financePreview } from './scripts/finance-preview';

const publicWorkbook = '/ejemplo-carga-inicial.xlsx';
const workbookPath = /\.(?:xls[xmb]?|xlt[xm]?|ods|ots|csv|tsv)(?:[ .]*\/|[ .]*$)/i;

// Vite serves public/ outside server.fs rules, including in the preview server.
function protectWorkbooks(server: Pick<ViteDevServer, 'middlewares'>) {
  server.middlewares.use((req, res, next) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname).replaceAll(
        '\\',
        '/'
      );
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (pathname === publicWorkbook || !workbookPath.test(pathname)) return next();
    res.writeHead(403, { 'Cache-Control': 'no-store' }).end();
  });
}

export default defineConfig({
  plugins: [
    {
      name: 'weekora-public-workbook',
      configureServer: protectWorkbooks,
      configurePreviewServer: protectWorkbooks,
    },
    react(),
    financePreview(fileURLToPath(new URL('.', import.meta.url))),
  ],
  clearScreen: false,
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        overlay: fileURLToPath(new URL('overlay.html', import.meta.url)),
        pulso: fileURLToPath(new URL('pulso.html', import.meta.url)),
        dot: fileURLToPath(new URL('pulso-dot.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      allow: [
        'index.html',
        'overlay.html',
        'pulso.html',
        'pulso-dot.html',
        'variants.html',
        'src',
        'node_modules',
      ],
    },
    watch: { ignored: ['**/src-tauri/**', '**/.local/**', '**/dist-pulso-demo/**'] },
  },
});
