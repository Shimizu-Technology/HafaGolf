import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockInit, mockCaptureException } = vi.hoisted(() => ({
  mockInit: vi.fn(),
  mockCaptureException: vi.fn(),
}));

vi.mock('@sentry/react', () => ({
  init: mockInit,
  captureException: mockCaptureException,
}));

import { captureException, initializeMonitoring, isMonitoringInitialized } from './monitoring';
import { monitoringPath, scrubSentryEvent, scrubTelemetry } from './utils/telemetryPrivacy';

describe('monitoring & telemetry privacy', () => {
  beforeEach(async () => {
    mockInit.mockReset();
    mockCaptureException.mockReset();
    await initializeMonitoring({ dsn: '' });
  });

  it('is a strict no-op when VITE_SENTRY_DSN is unset in env', async () => {
    expect(import.meta.env.VITE_SENTRY_DSN).toBeUndefined();
    expect(await initializeMonitoring()).toBe(false);
    expect(isMonitoringInitialized()).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();

    captureException(new Error('test error'));
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('lazily initializes Sentry with privacy scrubbing when a DSN is provided', async () => {
    expect(await initializeMonitoring({ dsn: 'https://public@o1.ingest.sentry.io/1', enabled: true })).toBe(true);
    expect(isMonitoringInitialized()).toBe(true);
    expect(mockInit).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://public@o1.ingest.sentry.io/1',
        enabled: true,
        beforeSend: expect.any(Function),
        beforeBreadcrumb: expect.any(Function),
      })
    );

    captureException(new Error('boom'), { email: 'golfer@example.test', page: '/scoring', total: 42 });
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      { extra: { email: '[redacted]', page: '/scoring', total: 42 } }
    );
  });

  it('scrubs real payment_links/session paths, query strings, and PII without mangling ordinary keys', () => {
    expect(monitoringPath('https://api.example.test/api/v1/payment_links/AbCd1234_-xyz987654/checkout?org=club')).toBe(
      'https://api.example.test/api/v1/payment_links/:token/checkout'
    );
    expect(monitoringPath('/api/v1/payment_links/AbCd1234_-xyz987654')).toBe('/api/v1/payment_links/:token');
    expect(monitoringPath('/api/v1/checkout/session/cs_live_12345?foo=bar')).toBe('/api/v1/checkout/session/:token');
    expect(monitoringPath('/api/v1/sponsor_access/verify?token=secret_magic_tok')).toBe('/api/v1/sponsor_access/verify');
    expect(monitoringPath('/api/v1/golfer_auth/verify?token=secret_magic_tok')).toBe('/api/v1/golfer_auth/verify');
    expect(monitoringPath('/admin/events/42/scoring?group=7')).toBe('/admin/events/:id/scoring');

    expect(
      scrubTelemetry({
        authorization: 'Bearer secret',
        phone: '+16715550123',
        total: 150,
        customer: 'club-member',
        somebody: 'still-visible',
        url: 'https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout?token=1',
        message:
          'Failed calling https://api.example.test/api/v1/sponsor_access/verify?token=secret99 for golfer@example.test (+1 671-555-0123)',
      })
    ).toEqual({
      authorization: '[redacted]',
      phone: '[redacted]',
      total: 150,
      customer: 'club-member',
      somebody: 'still-visible',
      url: 'https://api.example.test/api/v1/payment_links/:token/checkout',
      message: 'Failed calling https://api.example.test/api/v1/sponsor_access/verify for [redacted] ([redacted])',
    });
  });

  it('preserves Sentry IDs, git SHAs, SDK metadata, and browser User-Agent while scrubbing payload PII', () => {
    const eventId = 'b7ad6b71692033319988776655443322';
    const traceId = '1234567890abcdef1234567890abcdef';
    const spanId = 'b7ad6b7169203331';
    const gitSha = '674a19372e677a7bf4d16f47bd2aa435a3e0dfac';
    const chromeUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

    const scrubbed = scrubSentryEvent({
      event_id: eventId,
      release: gitSha,
      timestamp: 1796778797.123,
      sdk: { name: 'sentry.javascript.react', version: '11.24.0' },
      contexts: {
        trace: { trace_id: traceId, span_id: spanId, parent_span_id: '9988776655443322' },
        browser: { name: 'Chrome', version: '131.0.0.0' },
        os: { name: 'macOS', version: '15.0' },
        custom: { email: 'golfer@example.test' },
      },
      request: {
        url: 'https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout?token=1',
        query_string: 'token=1',
        cookies: 'sid=secret',
        headers: {
          Authorization: 'Bearer secret',
          'User-Agent': chromeUa,
        },
      },
      user: { email: 'golfer@example.test', id: 'user_1' },
      extra: { span_id: spanId, phone: '+16715550123', note: `Trace ${spanId} failed for golfer@example.test` },
      exception: {
        values: [
          {
            type: 'Error',
            value: `Fetch failed at https://api.example.test/api/v1/golfer_auth/verify?token=sec123 (ref ${spanId})`,
          },
        ],
      },
      breadcrumbs: [
        {
          category: 'fetch',
          message: 'GET /api/v1/payment_links/AbCd1234_-xyz?org=club',
          data: { url: 'https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout' },
        },
      ],
    });

    expect(scrubbed.event_id).toBe(eventId);
    expect(scrubbed.release).toBe(gitSha);
    expect(scrubbed.timestamp).toBe(1796778797.123);
    expect(scrubbed.sdk).toEqual({ name: 'sentry.javascript.react', version: '11.24.0' });
    expect(scrubbed.contexts).toEqual({
      trace: { trace_id: traceId, span_id: spanId, parent_span_id: '9988776655443322' },
      browser: { name: 'Chrome', version: '131.0.0.0' },
      os: { name: 'macOS', version: '15.0' },
      custom: { email: '[redacted]' },
    });
    expect(scrubbed.request).toEqual({
      url: 'https://api.example.test/api/v1/payment_links/:token/checkout',
      query_string: undefined,
      cookies: undefined,
      data: undefined,
      headers: {
        Authorization: '[redacted]',
        'User-Agent': chromeUa,
      },
    });
    expect(scrubbed.user).toEqual({ email: '[redacted]', id: 'user_1' });
    expect(scrubbed.extra).toEqual({
      span_id: spanId,
      phone: '[redacted]',
      note: `Trace ${spanId} failed for [redacted]`,
    });
    expect(scrubbed.exception.values[0].value).toBe(
      `Fetch failed at https://api.example.test/api/v1/golfer_auth/verify (ref ${spanId})`
    );
    expect(scrubbed.breadcrumbs[0]).toEqual({
      category: 'fetch',
      message: 'GET /api/v1/payment_links/:token',
      data: { url: 'https://api.example.test/api/v1/payment_links/:token/checkout' },
    });
  });
});
