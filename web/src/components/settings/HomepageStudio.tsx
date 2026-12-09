import { useState, type CSSProperties } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Calendar,
  Check,
  Eye,
  Heart,
  Image as ImageIcon,
  Layers,
  MapPin,
  Monitor,
  Phone,
  Sliders,
  Smartphone,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react';
import { buildBrandingCssVariables, resolveTournamentBranding } from '../../utils/branding';
import { formatEventDate } from '../../utils/dates';
import {
  HOMEPAGE_ARCHETYPES_BY_ID,
  HOMEPAGE_STUDIO_PACKS,
  SECTION_LABELS,
  resolveEffectiveHeroRender,
  resolveHomepageConfig,
  type ArtworkDisplay,
  type HeroSurface,
  type HomepageArchetype,
  type HomepageConfig,
  type HomepageSectionConfig,
  type HomepageSectionKey,
  type LandingMode,
  type LogoDisplay,
} from '../../utils/homepageConfig';
import { THEME_PACKS } from '../../utils/themePacks';
import {
  CharityBrightHero,
  CrestClassicHero,
  DefaultCleanHero,
  MemorialFormalHero,
} from '../themes/TournamentHeroes';
import { StatusPill } from '../ui/PublicPrimitives';

export interface HomepageStudioProps {
  orgName: string;
  orgConfig: HomepageConfig;
  eventConfig?: HomepageConfig | null;
  themePreset?: string | null;
  primaryColor?: string;
  accentColor?: string;
  logoUrl?: string | null;
  reversedLogoUrl?: string | null;
  commemorativeBannerUrl?: string | null;
  eventPhotoUrl?: string | null;
  emblemUrl?: string | null;
  eventName?: string;
  eventDate?: string;
  locationName?: string;
  entryFeeLabel?: string;
  tributeTitle?: string;
  tributeSubtitle?: string;
  onChangeOrgConfig: (next: HomepageConfig) => void;
  onChangeEventConfig?: (next: HomepageConfig, nextThemePreset?: string) => void;
}

const HERO_SURFACES: { value: HeroSurface; label: string; hint: string }[] = [
  { value: 'light_airy', label: 'Light Airy', hint: 'Best for dark-ink logos & formal tributes' },
  { value: 'brand_gradient', label: 'Brand Gradient', hint: 'Rich color wash with high-contrast white type' },
  { value: 'dark_editorial', label: 'Dark Editorial', hint: 'Deep collegiate header with gold rules' },
  { value: 'photo_scrim', label: 'Photo Scrim', hint: 'Dark contrast scrim over scenic photography' },
];

const ARTWORK_MODES: { value: ArtworkDisplay; label: string; hint: string }[] = [
  { value: 'showcase_split', label: '2-Column Framed Showcase', hint: 'Best for designed event flyers with text or logos' },
  { value: 'full_bleed_bg', label: 'Full-Bleed Scenic Photo', hint: 'For text-free golf course photography only' },
  { value: 'emblem_lockup', label: 'Emblem / Silhouette Lockup', hint: 'Compact emblem beside title; collapses cleanly if empty' },
  { value: 'none', label: 'No Hero Artwork', hint: 'Clean typographic header only' },
];

const LOGO_MODES: { value: LogoDisplay; label: string }[] = [
  { value: 'auto', label: 'Smart Single Logo (auto, never duplicates)' },
  { value: 'commemorative_banner', label: 'Commemorative Banner Only' },
  { value: 'org_logo', label: 'Organization Logo Only' },
  { value: 'reversed_logo', label: 'Reversed Light Logo Only' },
  { value: 'none', label: 'Hide Hero Logo' },
];

function MiniSectionPreview({
  sectionKey,
  previewDevice,
  eventDate,
  locationName,
  entryFeeLabel,
  orgName,
}: {
  sectionKey: HomepageSectionKey;
  previewDevice: 'desktop' | 'mobile';
  eventDate?: string;
  locationName?: string;
  entryFeeLabel?: string;
  orgName: string;
}) {
  const isMobile = previewDevice === 'mobile';
  const label = SECTION_LABELS[sectionKey].label;

  switch (sectionKey) {
    case 'key_stats_bar':
      return (
        <section aria-label={label} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
          <div className={`grid gap-2 ${isMobile ? 'grid-cols-2' : 'grid-cols-4'}`}>
            {[
              { icon: Calendar, k: 'Date', v: (eventDate ? formatEventDate(eventDate) : '') || 'May 15, 2027' },
              { icon: MapPin, k: 'Venue', v: locationName || 'Country Club' },
              { icon: Users, k: 'Fee', v: entryFeeLabel || '$300/team' },
              { icon: Award, k: 'Spots', v: 'Open' },
            ].map(({ icon: Icon, k, v }) => (
              <div key={k} className="min-w-0">
                <span className="flex items-center gap-1 text-[9px] font-medium text-slate-500">
                  <Icon className="h-2.5 w-2.5 text-brand-600" aria-hidden="true" />
                  {k}
                </span>
                <span className="block truncate text-[10px] font-semibold text-slate-900">{v}</span>
              </div>
            ))}
          </div>
        </section>
      );

    case 'event_details_card':
      return (
        <section aria-label={label} className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-900">Event Details &amp; Schedule</span>
            {entryFeeLabel && (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                {entryFeeLabel}
              </span>
            )}
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[10px] text-slate-600">
            <div className="rounded bg-slate-50 px-2 py-1">Check-in · 6:00 AM</div>
            <div className="rounded bg-slate-50 px-2 py-1">Shotgun · 7:00 AM</div>
          </div>
        </section>
      );

    case 'action_cards':
      return (
        <section aria-label={label} className={`grid gap-1.5 ${isMobile ? 'grid-cols-1' : 'grid-cols-3'}`}>
          {[
            { icon: Users, title: 'Register' },
            { icon: Award, title: 'Sponsor' },
            { icon: Heart, title: 'Donate' },
          ].map(({ icon: Icon, title }) => (
            <div
              key={title}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-semibold text-slate-800"
            >
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
                <Icon className="h-3 w-3" aria-hidden="true" />
              </span>
              <span className="truncate">{title}</span>
            </div>
          ))}
        </section>
      );

    case 'story_strip':
      return (
        <section aria-label={label} className="rounded-lg border border-slate-200 bg-white p-2.5">
          <p className="text-[10px] font-semibold text-slate-800">Impact Story Strip</p>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="flex aspect-[4/3] items-center justify-center rounded bg-slate-100 text-slate-400"
              >
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            ))}
          </div>
        </section>
      );

    case 'sponsor_wall':
      return (
        <section aria-label={label} className="rounded-lg border border-slate-200 bg-white p-2.5">
          <p className="text-[10px] font-semibold text-slate-800">Public Sponsor Wall</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {['Title', 'Gold', 'Silver', 'Hole'].map((tier) => (
              <span
                key={tier}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-medium text-slate-600"
              >
                {tier}
              </span>
            ))}
          </div>
        </section>
      );

    case 'raffle_spotlight':
      return (
        <section aria-label={label} className="flex items-center justify-between gap-2 rounded-lg bg-brand-900 px-2.5 py-2 text-white">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold">
            <Ticket className="h-3.5 w-3.5 text-accent-300" aria-hidden="true" />
            Raffle Spotlight
          </span>
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-medium">Check My Ticket</span>
        </section>
      );

    case 'contact_bar':
      return (
        <section aria-label={label} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] text-slate-600">
          <span className="flex items-center gap-1.5 truncate font-medium text-slate-800">
            <Phone className="h-3 w-3 text-brand-600" aria-hidden="true" />
            {orgName || 'Organizer Contact'}
          </span>
          <span className="shrink-0 text-[9px] text-slate-500">Email &amp; phone</span>
        </section>
      );
  }
}

export function HomepageStudio({
  orgName,
  orgConfig,
  eventConfig,
  themePreset,
  primaryColor,
  accentColor,
  logoUrl,
  reversedLogoUrl,
  commemorativeBannerUrl,
  eventPhotoUrl,
  emblemUrl,
  eventName,
  eventDate,
  locationName,
  entryFeeLabel,
  tributeTitle,
  tributeSubtitle,
  onChangeOrgConfig,
  onChangeEventConfig,
}: HomepageStudioProps) {
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const resolved = resolveHomepageConfig(orgConfig, eventConfig, themePreset);
  const activeMeta = HOMEPAGE_ARCHETYPES_BY_ID[resolved.archetype];
  const activePackId = activeMeta.themePreset;
  const activePack = THEME_PACKS[activePackId];
  const effectiveHero = resolveEffectiveHeroRender(resolved, Boolean(eventPhotoUrl));
  const darkSurface = effectiveHero.isDark;

  const patchTarget = (patch: Partial<HomepageConfig>, nextThemePreset?: string) => {
    const { landing_mode, ...eventPatch } = patch;
    // Landing behavior has a single persisted owner: organization.homepage_config
    if (landing_mode !== undefined) {
      onChangeOrgConfig({ ...orgConfig, landing_mode });
    }
    if (Object.keys(eventPatch).length > 0 || nextThemePreset) {
      if (onChangeEventConfig && eventConfig !== undefined) {
        const { landing_mode: _ignoredEventLandingMode, ...cleanEventConfig } = eventConfig || {};
        onChangeEventConfig({ ...cleanEventConfig, ...eventPatch }, nextThemePreset);
      } else {
        onChangeOrgConfig({ ...orgConfig, ...patch });
      }
    }
  };

  const selectArchetype = (archetype: HomepageArchetype) => {
    const meta = HOMEPAGE_ARCHETYPES_BY_ID[archetype];
    const nextPatch: Partial<HomepageConfig> = {
      archetype,
      hero_surface: meta.defaults.hero_surface,
      artwork_display: meta.defaults.artwork_display,
      logo_display: meta.defaults.logo_display,
      sections: meta.defaults.sections.map((s) => ({ ...s })),
    };
    patchTarget(nextPatch, meta.themePreset);
  };

  const updateSections = (nextSections: HomepageSectionConfig[]) => {
    patchTarget({ sections: nextSections });
  };

  const toggleSection = (index: number) => {
    const next = resolved.sections.map((s, i) => (i === index ? { ...s, enabled: !s.enabled } : s));
    updateSections(next);
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= resolved.sections.length) return;
    const next = [...resolved.sections];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateSections(next);
  };

  const brandHex = primaryColor && /^#[0-9a-f]{6}$/i.test(primaryColor) ? primaryColor : '#1E3A5F';
  const accentHex = accentColor && /^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : '#C5A059';
  const previewBranding = resolveTournamentBranding(
    {
      name: orgName,
      primary_color: brandHex,
      accent_color: accentHex,
      settings: { theme_preset: activePackId },
    },
    { theme_preset: activePackId, use_org_branding: true }
  );
  const scopedPreviewVars = buildBrandingCssVariables(previewBranding) as CSSProperties;
  const enabledSections = resolved.sections.filter((s) => s.enabled);

  const previewCta = (
    <span
      className={`inline-flex items-center px-3 py-1.5 text-[11px] font-semibold ${
        activePackId === 'memorial-formal' || activePackId === 'crest-classic'
          ? 'rounded-md'
          : 'rounded-full'
      } ${darkSurface ? 'bg-white text-brand-900' : 'bg-brand-600 text-brand-foreground'}`}
    >
      Register Now
    </span>
  );

  const formattedEventDate = eventDate ? formatEventDate(eventDate) : '';
  const heroProps = {
    pack: activePack,
    homepageConfig: resolved,
    title: eventName || orgName || 'Annual Golf Classic',
    organizerName: orgName,
    eventLine: [formattedEventDate || 'May 15, 2027', locationName || 'Country Club'].filter(Boolean).join(' · '),
    status: <StatusPill label="Registration Open" tone="open" onDark={darkSurface} />,
    action: previewCta,
    showBackLink: false,
    logoUrl,
    organizationLogoUrl: logoUrl,
    reversedLogoUrl,
    commemorativeBannerUrl,
    photoUrl: eventPhotoUrl,
    emblemUrl,
    tributeTitle,
    tributeSubtitle,
    compact: true,
    headingTag: 'p' as const,
  };

  return (
    <div className="space-y-6" data-testid="homepage-studio">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(340px,0.95fr)] xl:items-start">
        {/* Left column: 3-layer controls */}
        <div className="space-y-6">
          {/* Layer 1: Theme Pack (canonical four pack names shared across the platform) */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-700" />
              <h4 className="text-sm font-semibold text-gray-900">Layer 1 · Theme Pack</h4>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {HOMEPAGE_STUDIO_PACKS.map((item) => {
                const selected = activePackId === item.themePreset;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!selected) selectArchetype(item.id);
                    }}
                    aria-pressed={selected}
                    className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors active:scale-[0.99] ${
                      selected
                        ? 'border-brand-600 bg-brand-50/60 ring-2 ring-brand-600/20'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-gray-900">{item.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-gray-600">{item.tagline}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Layer 2: Structured Hero & Landing Controls */}
          <div className="space-y-4 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-brand-700" />
              <h4 className="text-sm font-semibold text-gray-900">Layer 2 · Hero &amp; Landing Controls</h4>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-gray-800">Landing Behavior</span>
                <select
                  value={resolved.landing_mode}
                  onChange={(e) => patchTarget({ landing_mode: e.target.value as LandingMode })}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                >
                  <option value="org_hub">Multi-Event Org Hub (org header + event cards)</option>
                  <option value="direct_to_active_event">Direct to Active Event (skip org listing)</option>
                </select>
                <span className="mt-1 block text-xs text-gray-500">
                  Use Direct to Active Event for single-tournament domains.
                </span>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-gray-800">Hero Surface</span>
                <select
                  value={resolved.hero_surface}
                  onChange={(e) => patchTarget({ hero_surface: e.target.value as HeroSurface })}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                >
                  {HERO_SURFACES.map((surface) => (
                    <option key={surface.value} value={surface.value}>
                      {surface.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-gray-500">
                  {HERO_SURFACES.find((s) => s.value === resolved.hero_surface)?.hint}
                </span>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-gray-800">Artwork Display Mode</span>
                <select
                  value={resolved.artwork_display}
                  onChange={(e) => patchTarget({ artwork_display: e.target.value as ArtworkDisplay })}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                >
                  {ARTWORK_MODES.map((mode) => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-gray-500">
                  {ARTWORK_MODES.find((m) => m.value === resolved.artwork_display)?.hint}
                </span>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-gray-800">Logo Rule</span>
                <select
                  value={resolved.logo_display}
                  onChange={(e) => patchTarget({ logo_display: e.target.value as LogoDisplay })}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                >
                  {LOGO_MODES.map((mode) => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-gray-500">
                  Prevents stacked or dark-on-dark duplicate logos automatically.
                </span>
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-gray-800">Eyebrow / Series Label (optional)</span>
              <input
                type="text"
                maxLength={120}
                value={resolved.eyebrow_label}
                onChange={(e) => patchTarget({ eyebrow_label: e.target.value })}
                placeholder="e.g. 12th Annual or 2027 Alumni Classic"
                className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
            </label>
          </div>

          {/* Layer 3: Sections Toggle & Reorder */}
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-brand-700" />
              <h4 className="text-sm font-semibold text-gray-900">Layer 3 · Page Sections (Toggle &amp; Order)</h4>
            </div>
            <div className="divide-y divide-gray-100">
              {resolved.sections.map((section, idx) => {
                const meta = SECTION_LABELS[section.key];
                return (
                  <div key={section.key} className="flex items-center justify-between gap-3 py-2.5">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={section.enabled}
                        onChange={() => toggleSection(idx)}
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-gray-900">{meta.label}</span>
                        <span className="block text-xs text-gray-500">{meta.description}</span>
                      </span>
                    </label>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveSection(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${meta.label} up`}
                        className="rounded-md border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(idx, 1)}
                        disabled={idx === resolved.sections.length - 1}
                        aria-label={`Move ${meta.label} down`}
                        className="rounded-md border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right column: Sticky Live Preview using the actual public hero component + section layout */}
        <div className="xl:sticky xl:top-6">
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-100 shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                <Eye className="h-3.5 w-3.5 text-brand-700" />
                <span>Live Preview</span>
                <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600">
                  {activePack.name}
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  aria-label="Desktop preview"
                  aria-pressed={previewDevice === 'desktop'}
                  className={`rounded-md p-1.5 ${
                    previewDevice === 'desktop' ? 'bg-white text-brand-700 shadow-xs' : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  aria-label="Mobile preview"
                  aria-pressed={previewDevice === 'mobile'}
                  className={`rounded-md p-1.5 ${
                    previewDevice === 'mobile' ? 'bg-white text-brand-700 shadow-xs' : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex justify-center p-4">
              <div
                data-testid="homepage-studio-preview"
                data-preview-device={previewDevice}
                data-preview-pack={activePackId}
                style={scopedPreviewVars}
                className={`w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition-[max-width] duration-200 ${
                  previewDevice === 'mobile' ? 'max-w-[290px]' : ''
                }`}
              >
                {/* Actual public TournamentHero component rendered in compact preview mode */}
                <div className="pointer-events-none select-none">
                  {activePackId === 'memorial-formal' && <MemorialFormalHero {...heroProps} />}
                  {activePackId === 'charity-bright' && <CharityBrightHero {...heroProps} />}
                  {activePackId === 'crest-classic' && (
                    <CrestClassicHero
                      {...heroProps}
                      progress={{ label: '18 of 36 teams registered', percent: 50 }}
                    />
                  )}
                  {activePackId === 'default-clean' && <DefaultCleanHero {...heroProps} />}
                </div>

                {/* Miniature visual page sections in exact configured order */}
                <div className="space-y-2.5 bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-[10px] font-medium text-slate-500">
                    <span>{enabledSections.length} visible sections</span>
                    <span>{resolved.landing_mode === 'direct_to_active_event' ? 'Direct Event URL' : 'Org Hub'}</span>
                  </div>
                  {enabledSections.map((sec) => (
                    <MiniSectionPreview
                      key={sec.key}
                      sectionKey={sec.key}
                      previewDevice={previewDevice}
                      eventDate={eventDate}
                      locationName={locationName}
                      entryFeeLabel={entryFeeLabel}
                      orgName={orgName}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
