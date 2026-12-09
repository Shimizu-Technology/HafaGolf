import { describe, expect, it } from 'vitest';
import {
  isPlatformHost,
  isStaticAssetPath,
  rewriteTenantHtml,
  sanitizeHexColor,
  sanitizeHttpUrl,
} from '../../netlify/edge-functions/lib/tenantMetaHtml';

const SAMPLE_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>HafaGolf | Golf Tournament Platform</title>
    <meta name="title" content="HafaGolf | Golf Tournament Platform" />
    <meta name="description" content="Online registration, sponsorships, check-in, digital raffles, and live leaderboards for golf tournaments." />
    <meta name="theme-color" content="#0f766e" />
    <meta name="apple-mobile-web-app-title" content="HafaGolf" />
    <meta name="application-name" content="HafaGolf" />
    <meta property="og:title" content="HafaGolf | Golf Tournament Platform" />
    <meta property="og:description" content="Online registration, sponsorships, check-in, digital raffles, and live leaderboards for golf tournaments." />
  </head>
  <body><div id="root"></div></body>
</html>`;

describe('Netlify edge tenant-meta HTML rewriter', () => {
  it('rewrites title, OG tags, theme-color, and app name for a custom tenant host', () => {
    const result = rewriteTenantHtml(SAMPLE_INDEX_HTML, {
      name: 'Island Alumni Golf',
      description: 'Annual island alumni charity golf classic.',
      primary_color: '#6B1D2F',
      banner_url: 'https://cdn.example.test/banner.jpg',
      canonicalUrl: 'https://club-golf.example.test/2027-classic',
    });

    expect(result).toContain('<title>Island Alumni Golf</title>');
    expect(result).toContain('<meta name="title" content="Island Alumni Golf" />');
    expect(result).toContain('<meta name="description" content="Annual island alumni charity golf classic." />');
    expect(result).toContain('<meta name="theme-color" content="#6B1D2F" />');
    expect(result).toContain('<meta name="apple-mobile-web-app-title" content="Island Alumni Golf" />');
    expect(result).toContain('<meta name="application-name" content="Island Alumni Golf" />');
    expect(result).toContain('<meta property="og:title" content="Island Alumni Golf" />');
    expect(result).toContain('<meta property="og:description" content="Annual island alumni charity golf classic." />');
    expect(result).toContain('<meta property="og:site_name" content="Island Alumni Golf" />');
    expect(result).toContain('<meta property="og:image" content="https://cdn.example.test/banner.jpg" />');
    expect(result).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(result).toContain('<meta name="twitter:title" content="Island Alumni Golf" />');
    expect(result).not.toContain('HafaGolf');
  });

  it('escapes HTML special characters and rejects unsafe colors or non-HTTP URLs', () => {
    const result = rewriteTenantHtml(SAMPLE_INDEX_HTML, {
      name: 'Club "A" & <B>',
      description: 'Line with "quotes" & <script>alert(1)</script>',
      primary_color: 'red; background:url(x)',
      banner_url: 'javascript:alert(1)',
      logo_url: 'https://cdn.example.test/logo.png',
    });

    expect(result).toContain('<title>Club &quot;A&quot; &amp; &lt;B&gt;</title>');
    expect(result).toContain('<meta name="theme-color" content="#0f766e" />');
    expect(result).toContain('<meta property="og:image" content="https://cdn.example.test/logo.png" />');
    expect(result).not.toContain('<script>');
    expect(result).not.toContain('javascript:');
    expect(sanitizeHexColor('#abc')).toBe('#abc');
    expect(sanitizeHexColor('not-a-color')).toBeNull();
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeNull();
  });

  it('preserves dollar-sign prices and $& sequences without String.prototype.replace backreference corruption', () => {
    const result = rewriteTenantHtml(SAMPLE_INDEX_HTML, {
      name: 'Pay $& Play Classic',
      description: 'Entry fee $150 per team, sponsors from $1000.',
      primary_color: '#1b4332',
    });

    expect(result).toContain('<title>Pay $&amp; Play Classic</title>');
    expect(result).toContain('<meta name="description" content="Entry fee $150 per team, sponsors from $1000." />');
    expect(result).toContain('<meta property="og:description" content="Entry fee $150 per team, sponsors from $1000." />');
    expect(result).toContain('<meta property="og:site_name" content="Pay $&amp; Play Classic" />');
    expect(result).not.toContain('HafaGolf');
  });

  it('skips static assets, admin routes, and platform hosts cleanly', () => {
    expect(isStaticAssetPath('/assets/index-123.js')).toBe(true);
    expect(isStaticAssetPath('/manifest.webmanifest')).toBe(true);
    expect(isStaticAssetPath('/admin/events')).toBe(true);
    expect(isStaticAssetPath('/spring-classic/register')).toBe(false);

    expect(isPlatformHost('golf.shimizu-technology.com')).toBe(true);
    expect(isPlatformHost('localhost:5173')).toBe(true);
    expect(isPlatformHost('preview--hafagolf.netlify.app')).toBe(true);
    expect(isPlatformHost('club-golf.example.test')).toBe(false);
  });
});
