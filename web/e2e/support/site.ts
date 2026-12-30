import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { build } from 'vite';
import tenantMeta from '../../netlify/edge-functions/tenant-meta';
import { clerkFixture, e2eDefines, WEB_ROOT } from './e2eApp';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

/** The real production build, service worker included. Each release gets its own file names, as a real one does. */
export async function buildRelease(name: string, outDir: string): Promise<string> {
  await build({
    root: WEB_ROOT,
    configFile: path.join(WEB_ROOT, 'vite.config.ts'),
    envFile: false,
    logLevel: 'silent',
    define: e2eDefines,
    plugins: [
      clerkFixture,
      {
        name: 'e2e-release-name',
        transform: (code, id) =>
          /\/src\/(?:main|pages\/OrgRegistrationPage|admin\/AdminRoutesApp)\.tsx$/.test(id)
            ? `${code}\nwindow.__release = ${JSON.stringify(name)};`
            : undefined,
      },
    ],
    build: { outDir, emptyOutDir: true },
  });
  return outDir;
}

/** How the site saved itself before pages were fetched network-first: the saved page always came first. */
export const PAGE_FIRST_WORKER = `
  self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil((async () => {
      const cache = await caches.open('old-copy');
      const page = await (await fetch('/index.html')).text();
      const files = [...page.matchAll(/(?:src|href)="(\\/assets\\/[^"]+)"/g)].map(([, file]) => file);
      await cache.addAll(['/index.html', ...files]);
    })());
  });
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (event) => {
    const page = event.request.mode === 'navigate';
    if (new URL(event.request.url).origin !== self.location.origin) return;
    event.respondWith(caches.match(page ? '/index.html' : event.request).then((saved) => saved || fetch(event.request)));
  });
`;

/** Serves one release at a time the way Netlify does: the edge function first, then files, then the app page. */
export class ReleaseSite {
  private server: Server | null = null;
  private dir = '';
  private worker: string | null = null;
  down = false;
  /** While set, pages (not files) never get an answer, like a connection that has stalled. */
  stalled = false;
  readonly requests: string[] = [];

  async start() {
    this.server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', this.origin);
      this.requests.push(url.pathname);
      if (this.down) return void request.socket.destroy();
      if (this.stalled && !path.extname(url.pathname)) return;
      void tenantMeta(new Request(url, { method: request.method }), { next: () => this.file(url.pathname) })
        .then(async (answer) => {
          response.writeHead(answer.status, Object.fromEntries(answer.headers));
          response.end(Buffer.from(await answer.arrayBuffer()));
        });
    });
    await new Promise<void>((resolve) => { this.server!.listen(0, 'localhost', resolve); });
  }

  get origin() {
    return `http://localhost:${(this.server!.address() as AddressInfo).port}`;
  }

  release(dir: string, { worker = null }: { worker?: string | null } = {}) {
    this.dir = dir;
    this.worker = worker;
  }

  stop() {
    this.server?.closeAllConnections();
    this.server?.close();
  }

  private async file(pathname: string): Promise<Response> {
    const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    if (pathname === '/sw.js' && this.worker) {
      return new Response(this.worker, { headers: { 'content-type': TYPES['.js'], 'cache-control': cache } });
    }
    const type = TYPES[path.extname(pathname)] ?? 'application/octet-stream';
    try {
      const body = await readFile(path.join(this.dir, pathname));
      return new Response(new Uint8Array(body), { headers: { 'content-type': type, 'cache-control': cache } });
    } catch {
      const page = await readFile(path.join(this.dir, 'index.html'));
      return new Response(new Uint8Array(page), { headers: { 'content-type': TYPES['.html'], 'cache-control': cache } });
    }
  }
}
