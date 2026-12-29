import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { ArrowRight } from 'lucide-react';
import { SiteCover } from '../themes/sites/SiteCovers';
import { lineDateParts } from '../themes/line/lineContent';
import { buildBrandingCssVariables, resolveTournamentBranding } from '../../utils/branding';
import type { ThemePackId } from '../../utils/themePacks';
import { FitField } from './FitField';
import { carryPlan, setPlan } from './planDraft';
import '../themes/line/line.css';
import '../themes/sites/site.css';

interface SampleStyle {
  id: ThemePackId;
  label: string;
  name: string;
  org: string;
  primary: string;
  accent: string;
  line: string;
  /** Shown once a visitor types their own name. */
  anyLine: string;
}

/** One made-up tournament per template. Colors are sample Brand Kits. */
const STYLES: SampleStyle[] = [
  { id: 'charity-bright', label: 'Charity', name: 'Swing for Swim Lessons', org: 'Sample Swim Fund', primary: '#0A6FA8', accent: '#FFC533', line: 'Every kid should know how to swim', anyLine: 'Every team helps' },
  { id: 'crest-classic', label: 'Alumni', name: 'Samplewood Alumni Classic', org: 'Samplewood Alumni', primary: '#1F3F8F', accent: '#E3B23C', line: 'Hosted by the Class of 2007', anyLine: 'Alumni golf tournament' },
  { id: 'memorial-formal', label: 'Memorial', name: 'Orrin V. Fairhollow Memorial Golf Tournament', org: 'Fairhollow Committee', primary: '#233A52', accent: '#B99A5B', line: 'Played each May in his memory', anyLine: 'Played in loving memory' },
  { id: 'default-clean', label: 'Club', name: 'Banyan Cup', org: 'Banyan Cup', primary: '#14614A', accent: '#D9A441', line: 'One day, eighteen holes', anyLine: 'One day, eighteen holes' },
];

const FACTS = [
  { label: 'Date', value: 'Sat, May 8', detail: '2027' },
  { label: 'Format', value: '2-Person Scramble', detail: 'Teams of 2' },
  { label: 'Start', value: 'Shotgun', detail: '8:00 AM · 18 holes' },
  { label: 'Field', value: '144', detail: 'players' },
  { label: 'Entry', value: '$150', detail: 'per player' },
];
const DATE = lineDateParts('2027-05-08');
const MAX_NAME = 60;

function cssVars(style: SampleStyle): CSSProperties {
  return buildBrandingCssVariables(resolveTournamentBranding({
    name: style.org, primary_color: style.primary, settings: { accent_color: style.accent, theme_preset: style.id },
  } as Parameters<typeof resolveTournamentBranding>[0])) as CSSProperties;
}

/**
 * On a phone only the top of the picture shows, so a long name is set smaller until all of it does.
 * A flag or card a longer name pushes onto the bottom edge stays out instead of being cut.
 */
function useWholePicture(phone: RefObject<HTMLDivElement>, key: string) {
  useLayoutEffect(() => {
    const title = phone.current?.querySelector<HTMLElement>('.sc-title');
    const frame = phone.current?.parentElement;
    if (!title || !frame) return;
    let live = true;
    const fit = () => {
      if (!live) return;
      title.style.fontSize = '';
      // Off a desktop, the last strip of the picture fades out. There, the phone has a rim.
      const fades = getComputedStyle(frame).overflowY === 'hidden';
      const end = fades ? frame.getBoundingClientRect().bottom - 24 : phone.current!.getBoundingClientRect().bottom - 14;
      if (fades) {
        let size = parseFloat(getComputedStyle(title).fontSize);
        while (size > 18 && title.getBoundingClientRect().bottom > end) {
          size -= 1.5;
          title.style.fontSize = `${size}px`;
        }
      }
      phone.current!.querySelectorAll<HTMLElement>('.sc-routing-flags > span, .sc-callouts > div').forEach((item) => {
        item.style.visibility = item.getBoundingClientRect().bottom > end ? 'hidden' : '';
      });
    };
    fit();
    document.fonts?.ready.then(fit).catch(() => undefined);
    const widths = ['(min-width: 60rem)', '(min-width: 38rem)'].map((query) => window.matchMedia?.(query));
    widths.forEach((width) => width?.addEventListener?.('change', fit));
    return () => {
      live = false;
      widths.forEach((width) => width?.removeEventListener?.('change', fit));
    };
  }, [phone, key]);
}

/** The same opening the live event page uses, inside a phone. Nothing in it can be tapped. */
function PhoneSite({ style, typed }: { style: SampleStyle; typed: string }) {
  const name = typed || style.name;
  const line = typed ? style.anyLine : style.line;
  const dark = style.id === 'charity-bright' || style.id === 'crest-classic';
  const phone = useRef<HTMLDivElement>(null);
  useWholePicture(phone, `${style.id} ${name}`);
  return (
    <div ref={phone} className="ph-phone ph-no-capture" {...{ inert: '' }} aria-hidden="true">
      <div className="ph-phone-view line-root st-root" data-line-skin={style.id}>
        <SiteCover
          as="p"
          packId={style.id}
          title={name}
          orgName={name}
          edition={style.id === 'charity-bright' ? null : line}
          lead={style.id === 'charity-bright' ? line : null}
          statusText="Registration open"
          date={DATE}
          venue="Your course"
          facts={FACTS}
          progress={{ percent: 45, label: '65 / 144 players registered', spotsLeft: null }}
          bar={<div className="st-bar"><span className="st-bar-home">{name.length > 26 ? 'Your logo' : name}</span></div>}
          actions={<>
            <span className={`line-btn line-btn--${dark ? 'accent' : 'brand'}`}>Register <ArrowRight className="h-4 w-4" /></span>
            <span className={`line-btn line-btn--${dark ? 'ghost-light' : 'ghost'}`}>Sponsor</span>
          </>}
        />
      </div>
    </div>
  );
}

export const HERO_HEADLINE = 'Run your golf tournament from one place.';

const STYLE_FONTS = ["600 1rem 'Yardage'", "600 1rem 'Poster'", "500 1rem 'Program Caps'", "500 1rem 'Program Text'", "700 1rem 'Crest Display'"];

/** Shows the opening style's course first and brings in the others once the page is quiet. */
function useCourseArt(styleId: ThemePackId) {
  const [ready, setReady] = useState<ThemePackId[]>([styleId]);
  useEffect(() => setReady((ids) => (ids.includes(styleId) ? ids : [...ids, styleId])), [styleId]);
  useEffect(() => {
    const all = () => {
      setReady(STYLES.map((item) => item.id));
      // Fetched with the pictures, so a style never lands in a stand-in typeface first.
      for (const font of STYLE_FONTS) document.fonts?.load(font).catch(() => undefined);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(all, { timeout: 4000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(all, 2500);
    return () => window.clearTimeout(handle);
  }, []);
  return ready;
}

export function NameIt() {
  const id = useId();
  const [styleId, setStyleId] = useState<ThemePackId>(STYLES[0].id);
  const [typed, setTyped] = useState('');
  const [landed, setLanded] = useState(0);
  const picked = useRef(false);
  const style = STYLES.find((item) => item.id === styleId) || STYLES[0];
  const vars = useMemo(() => cssVars(style), [style]);
  const ready = useCourseArt(styleId);
  const name = typed.trim();

  useEffect(() => setPlan({ name, style: picked.current ? style.label : '' }), [name, style]);
  // The template plays its own opening again once a name has settled.
  useEffect(() => {
    if (!name) return;
    const timer = window.setTimeout(() => setLanded((count) => count + 1), 550);
    return () => window.clearTimeout(timer);
  }, [name]);

  const type = (next: string) => {
    picked.current = true;
    setTyped(next);
  };
  const pick = (next: ThemePackId) => {
    picked.current = true;
    setStyleId(next);
  };

  return (
    <section id="top" className="ph-hero" data-style={style.id} style={vars} aria-labelledby="ph-home-title">
      <div className="ph-hero-grid">
        <div className="ph-stage">
          <div className="ph-courses" aria-hidden="true">
            {STYLES.map((item) => (
              <div key={item.id} data-course={item.id} data-on={item.id === style.id || undefined} data-ready={ready.includes(item.id) || undefined} />
            ))}
          </div>
          <h1 id="ph-home-title" className="ph-display">{HERO_HEADLINE}</h1>
          <div className="ph-hero-phone">
            <PhoneSite key={`${style.id}-${landed}`} style={style} typed={name} />
          </div>
        </div>
        <p className="ph-hero-lead">Sign-ups, sponsors, check-in, scores and the raffle, with a site that carries your name.</p>
        <div className="ph-try">
          <label htmlFor={id}>Type your tournament’s name</label>
          <FitField id={id} value={typed} maxLength={MAX_NAME} placeholder={style.name} fontKey={style.id} onChange={type} />
          <fieldset>
            <legend>Pick its style</legend>
            {STYLES.map((item) => (
              <label key={item.id}>
                <input type="radio" name={`${id}-style`} value={item.id} checked={item.id === styleId} onChange={() => pick(item.id)} />
                <span>{item.label}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="ph-hero-next">
          <a className="ph-action ph-action-main" href="/contact" onClick={carryPlan}>Plan a tournament <ArrowRight aria-hidden="true" size={18} /></a>
          <p>The date, course, price and drawings are samples. Your logo and colors go in too.</p>
        </div>
        <p className="sr-only" aria-live="polite">Showing the {style.label.toLowerCase()} style.</p>
      </div>
    </section>
  );
}
