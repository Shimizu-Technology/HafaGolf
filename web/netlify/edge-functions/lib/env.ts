declare const Netlify: { env?: { get?: (key: string) => string | undefined } } | undefined;
declare const Deno: { env?: { get?: (key: string) => string | undefined } } | undefined;

export function readEnv(key: string): string | undefined {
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

/** The platform's own address, when the site is set up with another one than the usual. */
export function getAdminOriginHost(): string | null {
  const configured = readEnv('VITE_ADMIN_ORIGIN');
  if (!configured) return null;
  try {
    return new URL(configured).hostname;
  } catch {
    return null;
  }
}
