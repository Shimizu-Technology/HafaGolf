const NO_STORE = { 'cache-control': 'no-store' };
const ADMIN_FILE = /^\/assets\/AdminRoutesApp-[\w-]+\.js$/;

/**
 * Copies of the site saved before the page itself was fetched network-first still open the old page, whose code
 * can't recover when the admin file it names is gone. This stands in for that file: it drops the old worker and
 * reloads once. Plain JavaScript, because the browser runs it as sent.
 */
const OPEN_NEW_ADMIN = `
const key = 'hafagolf:reloaded:admin';
let first = false;
try {
  first = !sessionStorage.getItem(key);
  sessionStorage.setItem(key, '1');
} catch { first = false; }
if (!first) throw new Error('The admin page file is no longer on the site.');
try {
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.unregister();
} catch { /* The reload is still worth a try. */ }
location.reload();
await new Promise((resolve) => setTimeout(resolve, 10000));
throw new Error('The admin page did not reload.');
export default function OpenNewAdmin() { return null; }
`;

/** Answers for /assets: a file that is gone must not come back as the app page, or be kept by the browser. */
export function answerAsset(pathname: string, method: string, response: Response): Response {
  const isPage = (response.headers.get('content-type') || '').toLowerCase().includes('text/html');
  if (response.status !== 404 && !isPage) return response;

  const body = (text: string) => (method === 'HEAD' ? null : text);
  if (ADMIN_FILE.test(pathname)) {
    return new Response(body(OPEN_NEW_ADMIN), {
      headers: { ...NO_STORE, 'content-type': 'text/javascript; charset=utf-8' },
    });
  }
  return new Response(body('This file is no longer on the site.\n'), {
    status: 404,
    headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' },
  });
}
