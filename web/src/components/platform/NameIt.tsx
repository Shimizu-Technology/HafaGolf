import { useId, useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { SiteCover } from '../themes/sites/SiteCovers';
import { lineDateParts } from '../themes/line/lineContent';
import { buildBrandingCssVariables, resolveTournamentBranding } from '../../utils/branding';
import type { ThemePackId } from '../../utils/themePacks';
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
  { id: 'charity-bright', label: 'Charity', name: 'Swing for Swim Lessons', org: 'Bright Harbor Fund', primary: '#0A6FA8', accent: '#FFC533', line: 'Every kid should know how to swim', anyLine: 'Every team helps' },
  { id: 'crest-classic', label: 'Alumni', name: 'Northpoint Alumni Classic', org: 'Northpoint Alumni', primary: '#1F3F8F', accent: '#E3B23C', line: 'Hosted by the Class of 2007', anyLine: 'Alumni golf tournament' },
  { id: 'memorial-formal', label: 'Memorial', name: 'Thomas R. Calder Memorial Golf Tournament', org: 'Calder Committee', primary: '#233A52', accent: '#B99A5B', line: 'Played each May in his memory', anyLine: 'Played in loving memory' },
  { id: 'default-clean', label: 'Club', name: 'Banyan Cup', org: 'Banyan Cup', primary: '#14614A', accent: '#D9A441', line: 'One day, eighteen holes', anyLine: 'One day, eighteen holes' },
];

const FACTS = [
  { label: 'Date', value: 'May 8', detail: 'Saturday, 2027' },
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

/** The same opening the live event page uses, inside a phone. Nothing in it can be tapped. */
function PhoneSite({ style, typed }: { style: SampleStyle; typed: string }) {
  const name = typed || style.name;
  const line = typed ? style.anyLine : style.line;
  const dark = style.id === 'charity-bright' || style.id === 'crest-classic';
  return (
    <div className="ph-phone" {...{ inert: '' }} aria-hidden="true">
      <div className="ph-phone-view line-root st-root" data-line-skin={style.id} key={style.id}>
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
        {style.id === 'charity-bright' && (
          <div className="st st--light st-ways-first">
            <div className="st-in st-ways">
              <div className="ph-way"><b>Play</b><span>$150 per player, teams of 2</span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export const HERO_HEADLINE = 'Run your golf tournament from one place.';

export function NameIt() {
  const id = useId();
  const [styleId, setStyleId] = useState<ThemePackId>(STYLES[0].id);
  const [typed, setTyped] = useState('');
  const style = STYLES.find((item) => item.id === styleId) || STYLES[0];
  const vars = useMemo(() => cssVars(style), [style]);
  const name = typed.trim() || style.name;

  return (
    <section id="top" className="ph-hero" data-style={style.id} style={vars} aria-labelledby="ph-home-title">
      <div className="ph-wrap ph-hero-grid">
        <div className="ph-hero-copy">
          <h1 id="ph-home-title" className="ph-display">{HERO_HEADLINE}</h1>
          <p>Sign-ups, sponsors, check-in, scores and the raffle, with a site that carries your name.</p>
          <div className="ph-actions">
            <a className="ph-action ph-action-main" href="/contact">Plan a tournament <ArrowRight aria-hidden="true" size={18} /></a>
            <a className="ph-action ph-action-text" href="#tournament-day">See the day <ArrowDown aria-hidden="true" size={16} /></a>
          </div>
        </div>
        <div className="ph-try">
          <label htmlFor={id}>Type your tournament’s name</label>
          <input
            id={id}
            type="text"
            value={typed}
            maxLength={MAX_NAME}
            placeholder={style.name}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          />
          <fieldset>
            <legend>Pick its style</legend>
            {STYLES.map((item) => (
              <label key={item.id}>
                <input type="radio" name={`${id}-style`} value={item.id} checked={item.id === styleId} onChange={() => setStyleId(item.id)} />
                <span>{item.label}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <figure className="ph-hero-phone">
          <PhoneSite style={style} typed={typed.trim()} />
          <figcaption>Sample date, course and price. Your logo and colors go in too.</figcaption>
          <p className="sr-only" aria-live="polite">Showing the {style.label.toLowerCase()} style for {name}.</p>
        </figure>
      </div>
    </section>
  );
}
