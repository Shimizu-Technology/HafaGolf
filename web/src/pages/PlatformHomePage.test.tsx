// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HERO_HEADLINE } from '../components/platform/PlatformHero';
import { PlatformHomePage } from './PlatformHomePage';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const tabs = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const panel = () => container.querySelector('[role="tabpanel"]:not([hidden])');
const checkInStatus = (testId: string) => container.querySelector(`[data-testid="${testId}"]`)?.textContent;

function press(el: HTMLElement, key: string) {
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubEnv('VITE_API_URL', '');
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('PlatformHomePage', () => {
  it('routes prospective organizers to contact and gives each public site its own logo and tab panel', () => {
    act(() => root.render(<PlatformHomePage />));

    expect(container.querySelector('h1')?.textContent).toBe(HERO_HEADLINE);
    const signIn = Array.from(container.querySelectorAll('header a')).find((a) => a.textContent?.includes('Organizer Sign In'));
    expect(signIn?.getAttribute('href')).toBe('/admin');
    const inquiry = container.querySelector<HTMLAnchorElement>('.ph-hero .ph-action-brass');
    expect(inquiry?.textContent?.trim()).toBe('Plan a tournament');
    expect(inquiry?.getAttribute('href')).toBe('/contact');
    expect(tabs().map((tab) => tab.textContent)).toEqual(['Alumni', 'Charity', 'Memorial']);
    expect(tabs().every((tab) => tab.querySelector('img'))).toBe(true);
    expect(panel()?.querySelector('a')?.href).toBe('https://fd-golf.shimizu-technology.com/');
    expect(container.querySelector('.ph-sheet')?.hasAttribute('data-interacted')).toBe(false);

    act(() => tabs()[1].click());
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs()[0].getAttribute('tabindex')).toBe('-1');
    expect(panel()?.id).toBe(tabs()[1].getAttribute('aria-controls'));
    expect(panel()?.getAttribute('aria-labelledby')).toBe(tabs()[1].id);
    expect(panel()?.querySelector('a')?.href).toBe('https://golfforwishes.com/');
    expect(container.querySelector('.ph-sheet')?.hasAttribute('data-interacted')).toBe(true);

    act(() => tabs()[2].click());
    expect(panel()?.querySelector('a')?.href).toBe('https://giaa-tournament.netlify.app/');
  });

  it('moves between event tabs with arrow, Home, and End keys', () => {
    act(() => root.render(<PlatformHomePage />));

    press(tabs()[0], 'ArrowRight');
    expect(document.activeElement).toBe(tabs()[1]);
    press(tabs()[1], 'End');
    expect(document.activeElement).toBe(tabs()[2]);
    expect(panel()?.textContent).toContain('GIAA Memorial Golf');
    press(tabs()[2], 'ArrowRight');
    expect(document.activeElement).toBe(tabs()[0]);
    press(tabs()[0], 'ArrowLeft');
    expect(document.activeElement).toBe(tabs()[2]);
    press(tabs()[2], 'Home');
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the check-in exercise usable and all stages in reading order', () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    act(() => root.render(<PlatformHomePage />));

    expect(addListener.mock.calls.some(([type]) => type === 'scroll')).toBe(false);
    expect(Array.from(container.querySelectorAll('.ph-day-list h3'), (heading) => heading.textContent)).toEqual([
      'Registration and the sponsor portal',
      'A–J and K–Z phone check-in',
      'Live raffle board and payout statement',
    ]);
    expect(checkInStatus('ph-checkin-count')).toBe('1 of 4 checked in');
    expect(checkInStatus('ph-waiver-count')).toBe('2 of 4 waivers signed');
    const checkIn = container.querySelector<HTMLButtonElement>('button[aria-label="Check in Greer Halvorsen"]');
    const waiver = container.querySelector<HTMLButtonElement>('button[aria-label="Waiver for Avery Lindqvist"]');

    act(() => checkIn?.click());
    expect(checkIn?.getAttribute('aria-pressed')).toBe('true');
    expect(checkInStatus('ph-checkin-count')).toBe('2 of 4 checked in');
    act(() => waiver?.click());
    expect(checkInStatus('ph-waiver-count')).toBe('3 of 4 waivers signed');
    act(() => checkIn?.click());
    expect(checkInStatus('ph-checkin-count')).toBe('1 of 4 checked in');
    const reset = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Reset');
    act(() => reset?.click());
    expect(checkInStatus('ph-waiver-count')).toBe('2 of 4 waivers signed');
  });
});
