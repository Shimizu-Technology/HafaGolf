import { getAdminOriginHost } from './lib/env.ts';
import { robotsTxt, sitemapXml } from './lib/searchFiles.ts';

/** robots.txt and sitemap.xml for the address that was asked, never another client's. */
export default function searchFiles(request: Request): Response {
  const { hostname, pathname } = new URL(request.url);
  const sitemap = pathname === '/sitemap.xml';
  return new Response(sitemap ? sitemapXml(hostname, getAdminOriginHost()) : robotsTxt(hostname), {
    headers: {
      'content-type': sitemap ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      vary: 'Host',
    },
  });
}

export const config = {
  path: ['/robots.txt', '/sitemap.xml'],
};
