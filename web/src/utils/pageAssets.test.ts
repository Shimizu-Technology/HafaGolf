import { expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import tenantMeta from '../../netlify/edge-functions/tenant-meta';

const ask = (path: string, answer: Response, method = 'GET') =>
  tenantMeta(new Request(`https://club.example.test${path}`, { method }), { next: async () => answer });
const appPage = () => new Response('<html></html>', { headers: { 'content-type': 'text/html; charset=UTF-8' } });

it.each([
  ['the app page', appPage],
  ['a missing file', () => new Response('Not found', { status: 404, headers: { 'cache-control': 'max-age=31536000, immutable' } })],
])('says a page file that is gone is missing, and keeps no copy (Netlify answers with %s)', async (_, answer) => {
  const response = await ask('/assets/OrgRegistrationPage-old.js', answer());
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).not.toContain('<html');
});

it('passes on files that exist, and "not changed" answers, as they are', async () => {
  const file = new Response('export {}', { headers: { 'content-type': 'text/javascript' } });
  expect(await ask('/assets/AdminRoutesApp-new.js', file)).toBe(file);
  const unchanged = new Response(null, { status: 304 });
  expect(await ask('/assets/index-new.css', unchanged)).toBe(unchanged);
});

it.each([
  ['an outage page', 503, {}],
  ['a redirect', 302, { location: '/elsewhere' }],
])('passes on %s as it is, because the file may still exist', async (_, status, headers) => {
  const answer = new Response('<html></html>', { status, headers: { 'content-type': 'text/html', ...headers } });
  expect(await ask('/assets/AdminRoutesApp-new.js', answer)).toBe(answer);
  expect(await ask('/assets/OrgRegistrationPage-new.js', answer)).toBe(answer);
});

it('answers only for the admin file itself with the script that opens the new admin', async () => {
  const response = await ask('/assets/AdminRoutesApp-D1_x-9.js', appPage());
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('text/javascript');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).toContain('location.reload()');
  for (const path of ['/assets/admin-clerk-old.js', '/assets/AdminRoutesApp-old.css']) {
    expect((await ask(path, appPage())).status, path).toBe(404);
  }
  expect(await (await ask('/assets/AdminRoutesApp-old.js', appPage(), 'HEAD')).text()).toBe('');
});

it('has the same rule in all three Netlify files, ahead of the app page', () => {
  for (const file of ['../netlify.toml', 'netlify.toml', 'public/_redirects']) {
    const text = readFileSync(file, 'utf8');
    const rule = text.search(/\/assets\/\*[\s\S]{0,40}\/missing-file\.txt[\s\S]{0,20}404/);
    expect(rule, file).toBeGreaterThan(-1);
    expect(rule, file).toBeLessThan(text.search(/\/index\.html/));
  }
  expect(existsSync('public/missing-file.txt')).toBe(true);
});
