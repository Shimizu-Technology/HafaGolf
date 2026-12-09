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
import { monitoringPath, scrubTelemetry } from './utils/telemetryPrivacy';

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
});
