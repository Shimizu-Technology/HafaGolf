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
  beforeEach(() => {
    mockInit.mockReset();
    mockCaptureException.mockReset();
    initializeMonitoring({ dsn: '' });
  });

  it('is a strict no-op when VITE_SENTRY_DSN is unset', () => {
    expect(initializeMonitoring({ dsn: '' })).toBe(false);
    expect(isMonitoringInitialized()).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();

    captureException(new Error('test error'));
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('initializes Sentry with privacy scrubbing when a DSN is provided', () => {
    expect(initializeMonitoring({ dsn: 'https://public@o1.ingest.sentry.io/1', enabled: true })).toBe(true);
    expect(isMonitoringInitialized()).toBe(true);
    expect(mockInit).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://public@o1.ingest.sentry.io/1',
        enabled: true,
        beforeSend: expect.any(Function),
        beforeBreadcrumb: expect.any(Function),
      })
    );

    captureException(new Error('boom'), { email: 'golfer@example.test', page: '/scoring' });
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      { extra: { email: '[redacted]', page: '/scoring' } }
    );
  });

  it('scrubs payment tokens, query strings, and PII fields', () => {
    expect(monitoringPath('https://golf.example.test/pay/tok_live_123?token=abc')).toBe(
      'https://golf.example.test/pay/:token'
    );
    expect(monitoringPath('/admin/events/42/scoring?group=7')).toBe('/admin/events/:id/scoring');
    expect(
      scrubTelemetry({
        authorization: 'Bearer secret',
        phone: '+16715550123',
        message: 'Failed at https://golf.example.test/pay/secret_tok',
      })
    ).toEqual({
      authorization: '[redacted]',
      phone: '[redacted]',
      message: 'Failed at /pay/:token',
    });
  });
});
