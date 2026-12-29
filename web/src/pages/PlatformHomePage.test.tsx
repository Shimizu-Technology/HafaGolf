// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HERO_HEADLINE } from '../components/platform/NameIt';
import { clearPlan, readPlan } from '../components/platform/planDraft';
import { ContactPage } from './ContactPage';
import { PlatformHomePage } from './PlatformHomePage';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const field = () => container.querySelector<HTMLTextAreaElement>('.ph-field textarea')!;
const style = (label: string) => Array.from(container.querySelectorAll<HTMLLabelElement>('.ph-try fieldset label')).find((el) => el.textContent === label)!.querySelector('input')!;
const phone = () => container.querySelector('.ph-hero .ph-phone')!;
const checkInStatus = (testId: string) => container.querySelector(`[data-testid="${testId}"]`)?.textContent;

function type(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubEnv('VITE_API_URL', '');
  clearPlan();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('PlatformHomePage', () => {
  it('leads with the headline, sends organizers to contact, and links the three real sites', () => {
    act(() => root.render(<PlatformHomePage />));

    expect(container.querySelector('h1')?.textContent).toBe(HERO_HEADLINE);
    const signIn = Array.from(container.querySelectorAll('header a')).find((a) => a.getAttribute('aria-label') === 'Organizer sign in');
    expect(signIn?.getAttribute('href')).toBe('/admin');
    const inquiry = container.querySelector<HTMLAnchorElement>('.ph-hero .ph-action-main');
    expect(inquiry?.textContent?.trim()).toBe('Plan a tournament');
    expect(inquiry?.getAttribute('href')).toBe('/contact');
    const sites = Array.from(container.querySelectorAll<HTMLAnchorElement>('.ph-sites a'));
    expect(sites.map((a) => a.href).sort()).toEqual([
      'https://fd-golf.shimizu-technology.com/',
      'https://giaa-tournament.netlify.app/',
      'https://golfforwishes.com/',
    ]);
    expect(sites.every((a) => a.querySelector('img'))).toBe(true);
  });

  it('puts a typed name in all four templates with a line that suits any event', () => {
    act(() => root.render(<PlatformHomePage />));
    expect(phone().textContent).toContain('Every kid should know how to swim');

    type('Fairhollow Open');
    expect(phone().textContent).toContain('Fairhollow Open');
    expect(phone().textContent).not.toContain('swim');
    for (const [label, pack] of [['Alumni', 'crest-classic'], ['Memorial', 'memorial-formal'], ['Club', 'default-clean'], ['Charity', 'charity-bright']]) {
      act(() => style(label).click());
      expect(phone().querySelector(`[data-line-skin="${pack}"]`)?.textContent).toContain('Fairhollow Open');
    }
    // The preview is a picture: nothing in it can be reached.
    expect(phone().hasAttribute('inert')).toBe(true);
    expect(phone().querySelector('a, button, input')).toBeNull();
  });

  it('keeps pasted line breaks out of the name', () => {
    act(() => root.render(<PlatformHomePage />));
    type('Fairhollow\n  Open');
    expect(field().value).toBe('Fairhollow Open');
  });

  it('carries the name and style to the contact form only when asked, then forgets them', async () => {
    const send = vi.spyOn(globalThis, 'fetch');
    act(() => root.render(<PlatformHomePage />));
    type('Fairhollow Open');
    act(() => style('Memorial').click());
    expect(sessionStorage.length).toBe(0);

    const link = container.querySelector<HTMLAnchorElement>('.ph-hero .ph-action-main')!;
    link.addEventListener('click', (event) => event.preventDefault());
    act(() => link.click());
    expect(link.getAttribute('href')).toBe('/contact');
    expect(readPlan()).toEqual({ name: 'Fairhollow Open', style: 'Memorial' });

    await act(async () => root.render(<ContactPage />));
    const values = Array.from(container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('form input, form textarea'), (el) => el.value);
    expect(values).toContain('Fairhollow Open');
    expect(values).toContain('We’re planning Fairhollow Open. We like the Memorial style.');
    expect(readPlan()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the check-in exercise usable and all stages in reading order', () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    act(() => root.render(<PlatformHomePage />));

    expect(addListener.mock.calls.some(([type]) => type === 'scroll')).toBe(false);
    expect(Array.from(container.querySelectorAll('.ph-step h3'), (heading) => heading.textContent)).toEqual([
      'Players and sponsors sign up on their phones',
      'Check-in from a phone, two lines at once',
      'Scores go up while they play',
      'Draw the raffle on the big screen',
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
