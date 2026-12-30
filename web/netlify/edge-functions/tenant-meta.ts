import { answerAsset } from './lib/pageAssets.ts';
import {
  isPlatformHost,
  isStaticAssetPath,
  normalizeHostname,
  rewriteTenantHtml,
  type TenantMetaPayload,
} from './lib/tenantMetaHtml.ts';

interface EdgeContext {
  next: () => Promise<Response>;
}

declare const Netlify: { env?: { get?: (key: string) => string | undefined } } | undefined;
declare const Deno: { env?: { get?: (key: string) => string | undefined } } | undefined;

const TENANT_CACHE_TTL_MS = 5 * 60 * 1000;
const TENANT_FETCH_TIMEOUT_MS = 800;
const MAX_TENANT_CACHE_ENTRIES = 200;

interface CacheEntry {
  value: TenantMetaPayload | null;
  expiresAt: number;
}

const tenantMetaCache = new Map<string, CacheEntry>();

function setCachedTenantMeta(key: string, value: TenantMetaPayload | null, now: number): void {
  if (tenantMetaCache.size >= MAX_TENANT_CACHE_ENTRIES) {
    for (const [entryKey, entry] of tenantMetaCache) {
      if (entry.expiresAt <= now) {
        tenantMetaCache.delete(entryKey);
      }
    }
    while (tenantMetaCache.size >= MAX_TENANT_CACHE_ENTRIES) {
      const oldestKey = tenantMetaCache.keys().next().value;
      if (!oldestKey) break;
      tenantMetaCache.delete(oldestKey);
    }
  }
  tenantMetaCache.set(key, { value, expiresAt: now + TENANT_CACHE_TTL_MS });
}

function readEnv(key: string): string | undefined {
  try {
    if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
      return Netlify.env.get(key);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof Deno !== 'undefined' && Deno?.env?.get) {
      return Deno.env.get(key);
    }
  } catch {
    // ignore
  }
  return undefined;
}

function getApiOrigin(): string {
  const configured = (readEnv('VITE_API_URL') || readEnv('HAFAGOLF_API_URL') || 'https://hafagolf-api.onrender.com').trim();
  return configured.replace(/\/+$/, '');
}

function getAdminOriginHost(): string | null {
  const configured = readEnv('VITE_ADMIN_ORIGIN');
  if (!configured) return null;
  try {
    return new URL(configured).hostname;
  } catch {
    return null;
  }
}

async function fetchTenantMeta(host: string, explicitOrgSlug: string | null): Promise<TenantMetaPayload | null> {
  const cacheKey = explicitOrgSlug ? `org:${explicitOrgSlug.toLowerCase()}` : `host:${host}`;
  const now = Date.now();
  const cached = tenantMetaCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const apiOrigin = getApiOrigin();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TENANT_FETCH_TIMEOUT_MS);

  try {
    const endpoint = explicitOrgSlug
      ? `${apiOrigin}/api/v1/organizations/${encodeURIComponent(explicitOrgSlug)}`
      : `${apiOrigin}/api/v1/tenant`;

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!explicitOrgSlug) {
      headers['X-Tenant-Host'] = host;
    }

    const res = await fetch(endpoint, { headers, signal: controller.signal });
    if (!res.ok) {
      if (res.status === 404) {
        setCachedTenantMeta(cacheKey, null, now);
      }
      return null;
    }

    const payload = (await res.json()) as {
      organization?: TenantMetaPayload;
      name?: string;
      description?: string | null;
      primary_color?: string | null;
      banner_url?: string | null;
      logo_url?: string | null;
    };

    const org = payload.organization ?? (payload.name ? (payload as TenantMetaPayload) : null);
    if (!org || !org.name) return null;

    setCachedTenantMeta(cacheKey, org, now);
    return org;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export default async function tenantMeta(request: Request, context: EdgeContext): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return context.next();
  }

  const url = new URL(request.url);
  if (url.pathname.startsWith('/assets/')) {
    return answerAsset(url.pathname, request.method, await context.next());
  }
  if (isStaticAssetPath(url.pathname)) {
    return context.next();
  }

  const host = normalizeHostname(url.hostname);
  const platformHost = isPlatformHost(host, getAdminOriginHost());
  // Only allow explicit ?org= preview override on platform/preview hosts for non-root paths
  // (the dedicated platform root `/` always renders the HafaGolf homepage); custom tenant domains
  // always resolve strictly by their own hostname so links cannot spoof another org's preview.
  const explicitOrgSlug =
    platformHost && url.pathname !== '/' ? url.searchParams.get('org')?.trim() || null : null;

  if (platformHost && !explicitOrgSlug) {
    return context.next();
  }

  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.toLowerCase().includes('text/html')) {
    return response;
  }

  const tenant = await fetchTenantMeta(host, explicitOrgSlug);
  if (!tenant) {
    return response;
  }

  const html = await response.text();
  const rewritten = rewriteTenantHtml(html, {
    ...tenant,
    canonicalUrl: `${url.origin}${url.pathname}`,
  });

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  const existingVary = headers.get('vary') || '';
  if (!existingVary.toLowerCase().split(',').map((v) => v.trim()).includes('host')) {
    headers.append('vary', 'Host');
  }

  return new Response(request.method === 'HEAD' ? null : rewritten, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const config = {
  path: '/*',
};
