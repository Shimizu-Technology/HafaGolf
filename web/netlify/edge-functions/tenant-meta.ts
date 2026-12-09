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
  const apiOrigin = getApiOrigin();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);

  try {
    const endpoint = explicitOrgSlug
      ? `${apiOrigin}/api/v1/organizations/${encodeURIComponent(explicitOrgSlug)}`
      : `${apiOrigin}/api/v1/tenant`;

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!explicitOrgSlug) {
      headers['X-Tenant-Host'] = host;
    }

    const res = await fetch(endpoint, { headers, signal: controller.signal });
    if (!res.ok) return null;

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
  if (isStaticAssetPath(url.pathname)) {
    return context.next();
  }

  const host = normalizeHostname(request.headers.get('x-forwarded-host') || request.headers.get('host') || url.hostname);
  const explicitOrgSlug = url.searchParams.get('org')?.trim() || null;

  if (isPlatformHost(host, getAdminOriginHost()) && !explicitOrgSlug) {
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
  headers.set('vary', 'Host');

  return new Response(request.method === 'HEAD' ? null : rewritten, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const config = {
  path: '/*',
};
