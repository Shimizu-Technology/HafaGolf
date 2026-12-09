const SECRET_KEY_RE =
  /authorization|cookie|token|credential|password|secret|email|phone|stripe|webhook|body|request_body/i;
const URL_KEY_RE = /url|href|from|to|path|filename|transaction/i;

export function monitoringPath(url: string): string {
  return url
    .split(/[?#]/)[0]
    .replace(/(\/pay\/)[^/]+/gi, '$1:token')
    .replace(/(\/webhooks\/stripe\/orgs\/)[^/]+/gi, '$1:token')
    .replace(/\/[0-9a-f-]{8,}/gi, '/:id')
    .replace(/\/\d+/g, '/:id');
}

export function scrubTelemetry<T>(value: T, key = ''): T {
  if (key && SECRET_KEY_RE.test(key)) {
    return '[redacted]' as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubTelemetry(item)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([name, item]) => [name, scrubTelemetry(item, name)])
    ) as T;
  }
  if (typeof value === 'string') {
    if (key && URL_KEY_RE.test(key)) {
      return monitoringPath(value) as T;
    }
    return value.replace(/(?:https?:\/\/[^\s]*\/pay\/|\/pay\/)[^\s/?#]+/gi, '/pay/:token') as T;
  }
  return value;
}
