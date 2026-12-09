const SECRET_KEY_RE =
  /authorization|cookie|token|credential|password|secret|email|phone|stripe|webhook|request_body|^(?:body|params|sql|name|contact_name|partner_name|donor_name|purchaser_name|golfer_name|winner_name)$/i;
const URL_KEY_RE = /^(?:url|href|from|to|path|filename|transaction)$/i;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"']+|\/[a-z0-9._~:/?#[\]@!$&'()*+,;=-]+/gi;
const EMAIL_IN_TEXT_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_IN_TEXT_RE = /(?:\+?\d[\d\s().-]{6,}\d)/g;

export function monitoringPath(url: string): string {
  return url
    .split(/[?#]/)[0]
    .replace(/(\/(?:api\/v1\/)?payment_links\/)[^/]+/gi, '$1:token')
    .replace(/(\/(?:api\/v1\/)?checkout\/session\/)[^/]+/gi, '$1:token')
    .replace(/(\/pay\/)[^/]+/gi, '$1:token')
    .replace(/(\/(?:api\/v1\/)?webhooks\/stripe\/orgs\/)[^/]+/gi, '$1:token')
    .replace(/\/[0-9a-f-]{8,}/gi, '/:id')
    .replace(/\/\d+/g, '/:id');
}

function scrubFreeText(input: string): string {
  return input
    .replace(URL_IN_TEXT_RE, (match) => monitoringPath(match))
    .replace(EMAIL_IN_TEXT_RE, '[redacted]')
    .replace(PHONE_IN_TEXT_RE, '[redacted]');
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
    return scrubFreeText(value) as T;
  }
  return value;
}
