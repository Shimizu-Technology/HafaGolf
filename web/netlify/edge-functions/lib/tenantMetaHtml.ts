export interface TenantMetaPayload {
  name: string;
  description?: string | null;
  primary_color?: string | null;
  banner_url?: string | null;
  logo_url?: string | null;
  canonicalUrl?: string | null;
}

const STATIC_EXT_RE =
  /\.(?:js|mjs|cjs|css|png|jpg|jpeg|gif|svg|webp|ico|json|webmanifest|txt|xml|map|woff|woff2|ttf|eot|pdf|mp4|webm)$/i;

export function isStaticAssetPath(pathname: string): boolean {
  if (pathname.startsWith('/assets/') || pathname.startsWith('/api/') || pathname.startsWith('/.netlify/')) {
    return true;
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return true;
  }
  return STATIC_EXT_RE.test(pathname);
}

export function normalizeHostname(rawHost: string | null | undefined): string {
  return (rawHost || '').trim().toLowerCase().replace(/:\d+$/, '');
}

export function isPlatformHost(hostname: string, adminOriginHost?: string | null): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return true;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.netlify.app') || host.endsWith('.netlify.live')) return true;
  if (adminOriginHost && host === normalizeHostname(adminOriginHost)) return true;
  if (host === 'golf.shimizu-technology.com') return true;
  return false;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHexColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : null;
}

export function sanitizeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function replaceMetaContent(html: string, attrName: 'name' | 'property', key: string, content: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(<meta\\s+[^>]*${attrName}=["']${escapedKey}["'][^>]*content=["'])([^"']*)(["'][^>]*>)`,
    'i'
  );
  if (pattern.test(html)) {
    const safeContent = escapeHtml(content);
    return html.replace(pattern, (_match, prefix: string, _existing: string, suffix: string) => `${prefix}${safeContent}${suffix}`);
  }
  return html;
}

export function rewriteTenantHtml(html: string, meta: TenantMetaPayload): string {
  const name = meta.name.trim();
  if (!name) return html;

  const description = (meta.description || `${name} — online registration, sponsorships, and tournament updates.`).trim();
  const themeColor = sanitizeHexColor(meta.primary_color);
  const imageUrl = sanitizeHttpUrl(meta.banner_url) || sanitizeHttpUrl(meta.logo_url);
  const canonicalUrl = sanitizeHttpUrl(meta.canonicalUrl);

  let output = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(name)}</title>`);
  output = replaceMetaContent(output, 'name', 'title', name);
  output = replaceMetaContent(output, 'name', 'description', description);
  output = replaceMetaContent(output, 'name', 'apple-mobile-web-app-title', name);
  output = replaceMetaContent(output, 'name', 'application-name', name);
  output = replaceMetaContent(output, 'property', 'og:title', name);
  output = replaceMetaContent(output, 'property', 'og:description', description);

  if (themeColor) {
    output = replaceMetaContent(output, 'name', 'theme-color', themeColor);
  }

  const extraTags: string[] = [
    `<meta property="og:site_name" content="${escapeHtml(name)}" />`,
    `<meta name="twitter:card" content="${imageUrl ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escapeHtml(name)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
  ];

  if (canonicalUrl) {
    extraTags.push(`<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`);
  }
  if (imageUrl) {
    extraTags.push(`<meta property="og:image" content="${escapeHtml(imageUrl)}" />`);
    extraTags.push(`<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`);
  }

  if (output.includes('</head>')) {
    const headBlock = `    ${extraTags.join('\n    ')}\n  </head>`;
    output = output.replace('</head>', () => headBlock);
  }

  return output;
}
