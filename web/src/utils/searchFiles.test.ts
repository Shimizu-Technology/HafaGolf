import { expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import searchFiles from '../../netlify/edge-functions/search-files';

const read = async (url: string) => {
  const response = searchFiles(new Request(url));
  return { type: response.headers.get('content-type'), text: await response.text() };
};
const pages = (xml: string) => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, page]) => page);

it.each(['golf.shimizu-technology.com', 'club.example.test'])('names only the address that was asked (%s)', async (host) => {
  const robots = await read(`https://${host}/robots.txt`);
  const sitemap = await read(`https://${host}/sitemap.xml`);
  expect(robots.type).toContain('text/plain');
  expect(sitemap.type).toContain('application/xml');
  expect(robots.text).toContain(`Sitemap: https://${host}/sitemap.xml\n`);
  const hosts = [...(robots.text + sitemap.text).matchAll(/https:\/\/([^/\s]+)/g)].map(([, name]) => name);
  expect(new Set(hosts)).toEqual(new Set([host]));
});

it('lists the platform pages on the platform and the front page on a client site', async () => {
  expect(pages((await read('https://golf.shimizu-technology.com/sitemap.xml')).text)).toEqual([
    'https://golf.shimizu-technology.com/', 'https://golf.shimizu-technology.com/contact',
    'https://golf.shimizu-technology.com/privacy', 'https://golf.shimizu-technology.com/terms',
  ]);
  expect(pages((await read('https://club.example.test/sitemap.xml')).text)).toEqual(['https://club.example.test/']);
});

it('keeps private pages out without hiding an event whose name starts the same way', async () => {
  const { text } = await read('https://club.example.test/robots.txt');
  const blocked = (path: string) => text.split('\n').filter((line) => line.startsWith('Disallow: ')).some((line) => {
    const rule = line.slice(10).replace(/[.?+()[\]{}|^\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${rule}`).test(path);
  });
  for (const path of ['/admin', '/admin/events', '/sponsor-portal?token=x', '/score/verify', '/golfer/dashboard', '/payment/success', '/pay/sample-token', '/pay/sample-token/success', '/spring-open/success?id=1']) expect(blocked(path), path).toBe(true);
  for (const path of ['/', '/spring-open', '/spring-open/register', '/score-day-2027', '/admin-cup', '/payday-open']) expect(blocked(path), path).toBe(false);
});

it('keeps previews out of search', async () => {
  const host = 'https://deploy-preview-1--sample.netlify.app';
  expect((await read(`${host}/robots.txt`)).text).toBe('User-agent: *\nDisallow: /\n');
  expect(pages((await read(`${host}/sitemap.xml`)).text)).toEqual([]);
});

it('leaves no fixed copy that every site would share', () => {
  expect(existsSync('public/robots.txt') || existsSync('public/sitemap.xml')).toBe(false);
});
