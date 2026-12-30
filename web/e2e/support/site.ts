import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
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

/**
 * The real production build, service worker included. Each release gets its own file names, as a real one does.
 * With `pagesRecover: false` its pages load as they did before `loadPage`: a file that is gone is just an error.
 */
export async function buildRelease(name: string, outDir: string, { pagesRecover = true } = {}): Promise<string> {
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
      !pagesRecover && {
        name: 'e2e-pages-without-recovery',
        enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/utils/pageFiles.ts')) return undefined;
          const plain = code.replace('lazy(() => loadPage(page, load))', 'lazy(load)');
          if (plain === code) throw new Error('lazyPage has changed: update this build of an older release.');
          return plain;
        },
      },
    ],
    build: { outDir, emptyOutDir: true },
  });
  return outDir;
}

/** The files a release's own service worker saves: all of them but the admin's. */
export const savedFiles = (dir: string) =>
  [...readFileSync(path.join(dir, 'sw.js'), 'utf8').matchAll(/url:\s*"(assets\/[^"]+)"/g)].map(([, file]) => `/${file}`);

/** How the site saved itself before pages were fetched network-first: the saved page always came first. */
export const pageFirstWorker = (dir: string) => `
  self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil((async () => {
      const cache = await caches.open('old-copy');
      await cache.addAll(${JSON.stringify(['/index.html', ...savedFiles(dir)])});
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
  private held: { file: RegExp; until: Promise<void> } | null = null;

  async start() {
    this.server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', this.origin);
      this.requests.push(url.pathname);
      if (this.down) return void request.socket.destroy();
      if (this.stalled && !path.extname(url.pathname)) return;
      void (this.held?.file.test(url.pathname) ? this.held.until : Promise.resolve())
        .then(() => tenantMeta(new Request(url, { method: request.method }), { next: () => this.file(url.pathname) }))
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

  /** Files matching this get no answer until the returned function is called. */
  hold(file: RegExp): () => void {
    let letGo = () => {};
    this.held = { file, until: new Promise<void>((resolve) => { letGo = resolve; }) };
    return letGo;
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
