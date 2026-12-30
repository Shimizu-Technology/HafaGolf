import { isPlatformHost, normalizeHostname } from './tenantMetaHtml.ts';

/** Pages that belong to one person or to the organizers. Whole paths, so an event named "score-day" is still found. */
const PRIVATE_PATHS = ['/admin', '/sponsor-portal', '/score', '/golfer', '/payment', '/pay'];

/** Previews and Netlify's own addresses are copies of the real site. */
const isCopy = (host: string) => !host || host.endsWith('.netlify.app') || host.endsWith('.netlify.live');

/** What a search engine may read at this address. One build serves every site, so the answer comes from the host. */
export function robotsTxt(rawHost: string): string {
  const host = normalizeHostname(rawHost);
  if (isCopy(host)) return 'User-agent: *\nDisallow: /\n';
  return [
    'User-agent: *',
    ...PRIVATE_PATHS.flatMap((path) => [`Disallow: ${path}$`, `Disallow: ${path}?`, `Disallow: ${path}/`]),
    'Disallow: /*/success',
    'Allow: /',
    '',
    `Sitemap: https://${host}/sitemap.xml`,
    '',
  ].join('\n');
}

/** The pages every site of its kind has. Events are linked from the front page. */
export function sitemapXml(rawHost: string): string {
  const host = normalizeHostname(rawHost);
  const pages = isCopy(host) ? [] : isPlatformHost(host) ? ['/', '/contact', '/privacy', '/terms'] : ['/'];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((page) => `  <url><loc>https://${host}${page}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}
