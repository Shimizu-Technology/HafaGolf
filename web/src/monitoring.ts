import * as Sentry from '@sentry/react';
import { scrubTelemetry } from './utils/telemetryPrivacy';

let monitoringInitialized = false;

export interface MonitoringConfig {
  dsn?: string;
  environment?: string;
  release?: string;
  tracesSampleRate?: number;
  enabled?: boolean;
}

export function initializeMonitoring(overrides?: MonitoringConfig): boolean {
  const dsn = (overrides?.dsn ?? (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? '').trim();
  if (!dsn) {
    monitoringInitialized = false;
    return false;
  }

  const enabled =
    overrides?.enabled ??
    (import.meta.env.PROD || import.meta.env.VITE_SENTRY_ENABLE_DEV === 'true');
  const tracesSampleRate =
    overrides?.tracesSampleRate ??
    Number.parseFloat((import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE as string | undefined) || '0.1');

  Sentry.init({
    dsn,
    enabled,
    environment:
      overrides?.environment ||
      (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ||
      import.meta.env.MODE,
    release: overrides?.release || (import.meta.env.VITE_SENTRY_RELEASE as string | undefined),
    sampleRate: 1,
    tracesSampleRate: Number.isFinite(tracesSampleRate) ? tracesSampleRate : 0.1,
    beforeSend(event) {
      const message = event.exception?.values?.[0]?.value || '';
      if (message.includes('ResizeObserver')) return null;
      if (message.includes('chrome-extension://')) return null;
      return scrubTelemetry(event);
    },
    beforeBreadcrumb: (breadcrumb) => scrubTelemetry(breadcrumb),
  });

  monitoringInitialized = true;
  return true;
}

export function isMonitoringInitialized(): boolean {
  return monitoringInitialized;
}

export function captureException(error: unknown, extra?: Record<string, unknown>): void {
  if (!monitoringInitialized) return;
  Sentry.captureException(error, extra ? { extra: scrubTelemetry(extra) } : undefined);
}

export { Sentry };
