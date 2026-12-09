import type * as SentryNamespace from '@sentry/react';
import { scrubSentryEvent, scrubTelemetry } from './utils/telemetryPrivacy';

let monitoringInitialized = false;
let sentryModulePromise: Promise<typeof SentryNamespace> | null = null;
let loadedSentry: typeof SentryNamespace | null = null;

export interface MonitoringConfig {
  dsn?: string;
  environment?: string;
  release?: string;
  tracesSampleRate?: number;
  enabled?: boolean;
}

function loadSentry(): Promise<typeof SentryNamespace> {
  if (!sentryModulePromise) {
    sentryModulePromise = import('@sentry/react').then((mod) => {
      loadedSentry = mod;
      return mod;
    });
  }
  return sentryModulePromise;
}

export async function initializeMonitoring(overrides?: MonitoringConfig): Promise<boolean> {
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

  const Sentry = await loadSentry();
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
      return scrubSentryEvent(event as unknown as Record<string, unknown>) as unknown as typeof event;
    },
    beforeBreadcrumb: (breadcrumb) => ({
      ...breadcrumb,
      ...(typeof breadcrumb.message === 'string' ? { message: scrubTelemetry(breadcrumb.message) } : {}),
      ...(breadcrumb.data ? { data: scrubTelemetry(breadcrumb.data) } : {}),
    }),
  });

  monitoringInitialized = true;
  return true;
}

export function isMonitoringInitialized(): boolean {
  return monitoringInitialized;
}

export function captureException(error: unknown, extra?: Record<string, unknown>): void {
  if (!monitoringInitialized) return;
  const payload = extra ? { extra: scrubTelemetry(extra) } : undefined;
  if (loadedSentry) {
    loadedSentry.captureException(error, payload);
    return;
  }
  void loadSentry().then((Sentry) => {
    if (monitoringInitialized) {
      Sentry.captureException(error, payload);
    }
  });
}
