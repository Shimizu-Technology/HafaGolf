import { describe, expect, it } from 'vitest';
import {
  isSensitiveAnalyticsRoute,
  sanitizePostHogProperties,
  sanitizeSearchForAnalytics,
  sanitizeUrlForAnalytics,
} from './PostHogProvider';

describe('PostHogProvider URL sanitization', () => {
  it('flags sponsor portal and credential-bearing query strings as sensitive', () => {
    expect(isSensitiveAnalyticsRoute('/sponsor-portal', '?token=secret123')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/SPONSOR-PORTAL/login', '')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/sponsor-portal/login', '')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/score/verify', '?token=abc')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/pay/secret123', '')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/payment/success', '')).toBe(false);
    expect(isSensitiveAnalyticsRoute('/summer-open', '?token=abc')).toBe(true);
    expect(isSensitiveAnalyticsRoute('/summer-open', '?org=highland')).toBe(false);
  });

  it('drops the token from a payment link, which other pages get as their referrer', () => {
    expect(sanitizePostHogProperties({ $referrer: 'https://club.example.com/pay/secret123?org=highland' }))
      .toEqual({ $referrer: 'https://club.example.com/pay?org=highland' });
    expect(sanitizeUrlForAnalytics('/pay/secret123')).toBe('/pay');
    expect(sanitizeUrlForAnalytics('https://club.example.com/payment/success')).toBe('https://club.example.com/payment/success');
  });

  it('strips token parameters while keeping safe query parameters', () => {
    expect(sanitizeUrlForAnalytics('https://club.example.com/sponsor-portal?token=secret123&org=highland'))
      .toBe('https://club.example.com/sponsor-portal?org=highland');
    expect(sanitizeSearchForAnalytics('?token=secret123&session_token=abc&tab=info'))
      .toBe('?tab=info');
    expect(sanitizePostHogProperties({
      $current_url: 'https://club.example.com/sponsor-portal?token=secret123',
      $session_entry_url: 'https://club.example.com/sponsor-portal?token=secret123',
      $referrer: 'https://club.example.com/sponsor-portal?access_token=xyz',
      $search: '?token=secret123',
      area: 'public',
    })).toEqual({
      $current_url: 'https://club.example.com/sponsor-portal',
      $session_entry_url: 'https://club.example.com/sponsor-portal',
      $referrer: 'https://club.example.com/sponsor-portal',
      $search: '',
      area: 'public',
    });
  });
});
