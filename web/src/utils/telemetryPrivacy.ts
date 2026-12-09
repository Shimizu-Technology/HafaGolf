const SECRET_KEY_RE =
  /authorization|cookie|token|credential|password|secret|email|phone|stripe|webhook|request_body|^(?:body|params|sql|name|contact_name|partner_name|donor_name|purchaser_name|golfer_name|winner_name)$/i;
const URL_KEY_RE = /^(?:url|href|from|to|path|filename|transaction)$/i;
const PRESERVED_KEY_RE =
  /^(?:event_id|trace_id|span_id|parent_span_id|public_key|release|sdk|sample_rand|sample_rate|timestamp|start_timestamp|user-agent|user_agent)$/i;
const PRESERVED_CONTEXT_KEYS = new Set(['trace', 'browser', 'os', 'runtime', 'device', 'app']);
const URL_IN_TEXT_RE =
  /https?:\/\/[^\s<>"']+|(?<![A-Za-z0-9._-])\/(?:api|pay|admin|sponsor-portal|score|webhooks|payment_links)\/[^\s<>"']+/gi;
const EMAIL_IN_TEXT_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_IN_TEXT_RE =
  /(?<![A-Za-z0-9_])(?:\+?\d{1,3}[\s.-]?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\d{3}[\s.-]\d{3}[\s.-]\d{4}|\d{3}[\s.-]\d{4})(?![A-Za-z0-9_])/g;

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
  if (key && PRESERVED_KEY_RE.test(key)) {
    return value;
  }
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

/**
 * Scrubs only payload sections of a Sentry event while leaving structural
 * envelope/trace/SDK/browser fields untouched so Sentry never drops events or breaks traces.
 */
export function scrubSentryEvent<T extends Record<string, unknown>>(event: T): T {
  const next: Record<string, unknown> = { ...event };

  if (typeof next.message === 'string') {
    next.message = scrubFreeText(next.message);
  }
  if (typeof next.transaction === 'string') {
    next.transaction = monitoringPath(next.transaction);
  }
  if (next.exception && typeof next.exception === 'object') {
    const exception = next.exception as { values?: Array<Record<string, unknown>> };
    if (Array.isArray(exception.values)) {
      next.exception = {
        ...exception,
        values: exception.values.map((item) => ({
          ...item,
          ...(typeof item.value === 'string' ? { value: scrubFreeText(item.value) } : {}),
        })),
      };
    }
  }
  if (next.request && typeof next.request === 'object') {
    const req = next.request as Record<string, unknown>;
    next.request = {
      ...req,
      ...(typeof req.url === 'string' ? { url: monitoringPath(req.url) } : {}),
      query_string: undefined,
      cookies: undefined,
      data: req.data ? scrubTelemetry(req.data) : undefined,
      headers: req.headers ? scrubTelemetry(req.headers) : undefined,
    };
  }
  if (next.tags && typeof next.tags === 'object') {
    next.tags = scrubTelemetry(next.tags);
  }
  if (next.extra && typeof next.extra === 'object') {
    next.extra = scrubTelemetry(next.extra);
  }
  if (next.user && typeof next.user === 'object') {
    next.user = scrubTelemetry(next.user);
  }
  if (next.contexts && typeof next.contexts === 'object') {
    const contexts = next.contexts as Record<string, unknown>;
    next.contexts = Object.fromEntries(
      Object.entries(contexts).map(([ctxName, ctxVal]) => [
        ctxName,
        PRESERVED_CONTEXT_KEYS.has(ctxName) ? ctxVal : scrubTelemetry(ctxVal),
      ])
    );
  }
  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs.map((crumb) => {
      if (!crumb || typeof crumb !== 'object') return crumb;
      const c = crumb as Record<string, unknown>;
      return {
        ...c,
        ...(typeof c.message === 'string' ? { message: scrubFreeText(c.message) } : {}),
        ...(c.data ? { data: scrubTelemetry(c.data) } : {}),
      };
    });
  }

  return next as T;
}
