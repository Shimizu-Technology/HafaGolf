import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ThemePackDefinition } from '../../utils/themePacks';
import {
  resolveEffectiveHeroRender,
  resolveHeroLogo,
  resolveHomepageConfig,
  type ResolvedHomepageConfig,
} from '../../utils/homepageConfig';

export interface TournamentThemeHeroProps {
  pack: ThemePackDefinition;
  homepageConfig?: ResolvedHomepageConfig;
  title: string;
  organizerName?: string;
  edition?: string | null;
  eventLine: string;
  status: ReactNode;
  action?: ReactNode;
  showBackLink?: boolean;
  backLinkTo?: string;
  logoUrl?: string | null;
  organizationLogoUrl?: string | null;
  reversedLogoUrl?: string | null;
  photoUrl?: string | null;
  emblemUrl?: string | null;
  commemorativeBannerUrl?: string | null;
  tributeTitle?: string | null;
  tributeSubtitle?: string | null;
  progress?: { label: string; percent: number | null };
  /** Renders tighter spacing and typography for embedded previews (Style Switcher, Homepage Studio). */
  compact?: boolean;
  /** Override heading tag when embedded inside another page that already has an <h1>. */
  headingTag?: 'h1' | 'h3' | 'p';
}

function BackToEvents({ light = false, to = '/', show = true }: { light?: boolean; to?: string; show?: boolean }) {
  if (!show) return null;
  return (
    <Link
      to={to}
      className={`inline-flex min-h-11 items-center gap-1 text-sm font-medium transition-colors hover:underline ${
        light ? 'text-white/90 hover:text-white' : 'text-slate-600 hover:text-slate-900'
      }`}
    >
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      Back to Events
    </Link>
  );
}

function formatEdition(edition?: string | null): string | null {
  const label = edition?.trim();
  if (!label) return null;
  return /^\d+(st|nd|rd|th)$/i.test(label) ? `${label} Annual` : label;
}

function heroSurfaceClasses(surface: 'light_airy' | 'brand_gradient' | 'dark_editorial' | 'photo_scrim', pack: ThemePackDefinition): string {
  switch (surface) {
    case 'light_airy':
      return 'border-b border-slate-200/80 bg-[linear-gradient(180deg,#f8fbff_0%,#eef5fb_55%,#f2faf6_100%)] text-[#1e3553]';
    case 'dark_editorial':
      return 'border-y-4 border-accent-400 bg-gradient-to-br from-brand-900 via-brand-950 to-brand-950 text-white';
    case 'photo_scrim':
      return 'bg-brand-950 text-white';
    case 'brand_gradient':
    default:
      return `${pack.hero.gradientClass} text-white`;
  }
}

/**
 * Ceremonial Light (maps memorial-formal):
 * Supports all configured hero surfaces while defaulting to light airy slate/sky/emerald wash.
 */
export function MemorialFormalHero({
  pack,
  homepageConfig,
  title,
  organizerName,
  edition,
  eventLine,
  status,
  action,
  showBackLink = true,
  backLinkTo = '/',
  organizationLogoUrl,
  logoUrl,
  reversedLogoUrl,
  photoUrl,
  emblemUrl,
  commemorativeBannerUrl,
  tributeTitle,
  tributeSubtitle,
  compact = false,
  headingTag = 'h1',
}: TournamentThemeHeroProps) {
  const Heading = headingTag;
  const cfg = homepageConfig ?? resolveHomepageConfig(null, null, pack.id);
  const render = resolveEffectiveHeroRender(cfg, Boolean(photoUrl));
  const heroLogo = resolveHeroLogo({
    logoDisplay: cfg.logo_display,
    isDarkSurface: render.isDark,
    commemorativeBannerUrl,
    logoUrl,
    organizationLogoUrl,
    reversedLogoUrl,
  });
  const editionLabel = formatEdition(edition);
  const eyebrowText = cfg.eyebrow_label || tributeTitle || '';
  const showSilhouette = Boolean(emblemUrl) && render.showEmblem;
  const lightSurface = !render.isDark;

  return (
    <div
      className={`relative isolate overflow-hidden ${heroSurfaceClasses(render.surface, pack)}`}
      style={
        lightSurface
          ? {
              backgroundImage:
                'radial-gradient(rgba(30,53,83,0.06) 1px, transparent 1px), linear-gradient(180deg,#f8fbff 0%,#eef5fb 55%,#f2faf6 100%)',
              backgroundSize: '24px 24px, 100% 100%',
            }
          : undefined
      }
    >
      {render.showFullBleedPhoto && photoUrl && (
        <>
          <img src={photoUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/45 to-black/30" />
        </>
      )}
      <div className={compact ? 'mx-auto max-w-5xl px-5 pb-6 pt-5' : 'mx-auto max-w-5xl px-4 pb-10 pt-3 sm:px-6 sm:pb-14'}>
        <div className="flex items-center justify-between">
          <BackToEvents light={render.isDark} to={backLinkTo} show={showBackLink} />
        </div>
        <div className={`${compact ? 'mt-0' : 'mt-2'} flex flex-col items-center text-center`}>
          {heroLogo.url && (
            <img
              src={heroLogo.url}
              alt={heroLogo.kind === 'commemorative' ? 'Commemorative banner' : organizerName || 'Organizer logo'}
              className={`${
                compact
                  ? 'max-h-12 w-auto max-w-full object-contain'
                  : heroLogo.kind === 'commemorative'
                  ? 'max-h-24 w-auto max-w-full object-contain sm:max-h-28'
                  : 'h-20 w-auto max-w-full object-contain sm:h-24'
              } ${render.isDark && heroLogo.kind === 'standard' ? 'rounded-xl bg-white/95 p-2' : ''}`}
            />
          )}

          {status && <div className={compact ? 'mt-2' : 'mt-5'}>{status}</div>}

          {eyebrowText && (
            <p className={`${compact ? 'mt-2.5 text-xs tracking-[0.12em]' : 'mt-4 text-xl tracking-[0.06em] sm:text-3xl'} font-extrabold uppercase ${render.isDark ? 'text-white' : 'text-[#1e3553]'}`}>
              {eyebrowText}
            </p>
          )}

          {editionLabel && (
            <p className={`${compact ? 'mt-1 text-sm' : 'mt-1.5 text-lg sm:text-2xl'} font-theme-heading italic ${render.isDark ? 'text-white/85' : 'text-[#3b526b]'}`}>
              {editionLabel}
            </p>
          )}

          <div className={`${compact ? 'mt-2' : 'mt-4'} flex max-w-4xl items-center justify-center gap-4 sm:gap-6`}>
            {showSilhouette && emblemUrl && (
              <img
                src={emblemUrl}
                alt="Tribute emblem"
                className={compact ? 'h-12 w-auto shrink-0 object-contain' : 'h-20 w-auto shrink-0 object-contain sm:h-28'}
              />
            )}
            <div className={`min-w-0 ${showSilhouette ? 'text-left' : 'text-center'}`}>
              <Heading
                className={
                  compact
                    ? `break-words font-theme-heading text-xl font-bold leading-tight sm:text-2xl ${render.isDark ? 'text-white' : 'text-[#1e3553]'}`
                    : render.isDark
                    ? 'break-words font-theme-heading text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl'
                    : pack.typography.tournamentTitleClass
                }
              >
                {title}
              </Heading>
              {tributeSubtitle && (
                <p className={`${compact ? 'mt-1 text-xs' : 'mt-1.5 text-sm sm:text-base'} break-words font-bold uppercase tracking-[0.14em] ${render.isDark ? 'text-accent-300' : 'text-[#b38928]'}`}>
                  {tributeSubtitle}
                </p>
              )}
            </div>
          </div>

          <div aria-hidden="true" className={`${compact ? 'mt-3' : 'mt-5'} h-px w-16 bg-accent-500/75`} />

          {eventLine && (compact || !cfg.sections.some((s) => s.key === 'event_details_card' && s.enabled)) && (
            <p className={`${compact ? 'mt-2.5 text-xs' : 'mt-4 text-base'} ${render.isDark ? 'text-white/85' : 'text-slate-600'}`}>{eventLine}</p>
          )}

          {action && <div className={`${compact ? 'mt-4' : 'mt-6'} flex flex-wrap items-center justify-center gap-3`}>{action}</div>}

          {render.showSplitPhoto && photoUrl && (
            <div className="mt-7 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200/90 bg-white/90 p-2.5 shadow-sm">
              <img
                src={photoUrl}
                alt={`${title} event artwork`}
                className="aspect-[16/10] w-full rounded-xl bg-white object-contain"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Charity Showcase & Scenic Photo (maps charity-bright):
 * - showcase_split: Rich brand gradient (or configured surface) + 2-column split (text/CTA left, framed intact flyer right).
 * - full_bleed_bg: Full-bleed text-free golf photography with dark contrast scrim.
 */
export function CharityBrightHero({
  pack,
  homepageConfig,
  title,
  organizerName,
  edition,
  eventLine,
  status,
  action,
  showBackLink = true,
  backLinkTo = '/',
  organizationLogoUrl,
  logoUrl,
  reversedLogoUrl,
  photoUrl,
  emblemUrl,
  compact = false,
  headingTag = 'h1',
}: TournamentThemeHeroProps) {
  const Heading = headingTag;
  const cfg = homepageConfig ?? resolveHomepageConfig(null, null, pack.id);
  const render = resolveEffectiveHeroRender(cfg, Boolean(photoUrl));
  const editionLabel = formatEdition(edition);

  const heroLogo = resolveHeroLogo({
    logoDisplay: cfg.logo_display,
    isDarkSurface: render.isDark,
    logoUrl,
    organizationLogoUrl,
    reversedLogoUrl,
  });

  const showExplicitLogo = cfg.logo_display !== 'auto' && Boolean(heroLogo.url);

  if (render.showFullBleedPhoto && photoUrl) {
    return (
      <div className="relative isolate overflow-hidden bg-brand-950 text-white">
        <img src={photoUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/40 to-black/25"
        />
        <div className={compact ? 'mx-auto flex min-h-[14rem] max-w-6xl flex-col justify-between gap-6 px-5 pb-6 pt-4' : 'mx-auto flex min-h-[25rem] max-w-6xl flex-col justify-between gap-16 px-4 pb-10 pt-4 sm:min-h-[30rem] sm:px-8 sm:pb-12'}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {showBackLink ? (
              <div className="rounded-full bg-black/45 px-3 backdrop-blur-xs">
                <BackToEvents light to={backLinkTo} show={showBackLink} />
              </div>
            ) : (
              <div />
            )}
            {heroLogo.url && (
              <img
                src={heroLogo.url}
                alt={organizerName || 'Organizer logo'}
                className={`${compact ? 'h-9 max-w-[8rem]' : 'h-12 max-w-[11rem] sm:h-14'} rounded-lg object-contain ${
                  heroLogo.kind === 'reversed' ? 'bg-black/35 p-2' : 'bg-white/95 p-2'
                }`}
              />
            )}
          </div>

          <div className="max-w-3xl">
            <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
              {status}
              {editionLabel && <span className="text-sm font-semibold text-white/90">{editionLabel}</span>}
            </div>
            <Heading className={compact ? 'break-words font-theme-heading text-xl font-extrabold tracking-tight text-white sm:text-2xl' : pack.typography.tournamentTitleClass}>
              {title}
            </Heading>
            {eventLine && <p className={`${compact ? 'mt-2 text-xs' : 'mt-3 text-base sm:text-lg'} font-medium text-white/90`}>{eventLine}</p>}
            {action && <div className={`${compact ? 'mt-4' : 'mt-6'} flex flex-wrap items-center gap-3`}>{action}</div>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative isolate overflow-hidden ${heroSurfaceClasses(render.surface, pack)}`}>
      {render.isDark && <div aria-hidden="true" className={`absolute inset-0 -z-10 ${pack.hero.overlayClass}`} />}
      {/* Celebratory warm ribbon along top edge to distinguish charity-bright structurally */}
      <div aria-hidden="true" className="h-1.5 w-full bg-gradient-to-r from-accent-400 via-accent-300 to-brand-400" />
      <div className={compact ? 'mx-auto max-w-6xl px-5 py-6' : 'mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12 lg:py-14'}>
        <div
          className={
            render.showSplitPhoto
              ? compact
                ? 'grid items-center gap-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]'
                : 'grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12'
              : 'max-w-3xl'
          }
        >
          <div className="min-w-0">
            {(showBackLink || showExplicitLogo || (emblemUrl && render.showEmblem) || (heroLogo.url && !render.showSplitPhoto)) && (
              <div className={`${compact ? 'mb-3' : 'mb-5'} flex flex-wrap items-center gap-3`}>
                {showExplicitLogo && heroLogo.url ? (
                  <img
                    src={heroLogo.url}
                    alt={organizerName || 'Organizer logo'}
                    className={`${compact ? 'h-8 max-w-[7rem]' : 'h-11 max-w-[10rem]'} rounded-lg object-contain ${
                      render.isDark && heroLogo.kind === 'standard' ? 'bg-white p-1.5' : render.isDark ? 'bg-white/10 p-1.5' : ''
                    }`}
                  />
                ) : emblemUrl && render.showEmblem ? (
                  <div
                    className={`flex ${compact ? 'h-9 w-9 p-1.5' : 'h-11 w-11 p-2'} shrink-0 items-center justify-center rounded-2xl ${
                      render.isDark ? 'bg-accent-400/20 ring-2 ring-accent-300/40' : 'bg-brand-600/10 ring-1 ring-brand-600/20'
                    }`}
                  >
                    <img src={emblemUrl} alt="" className="h-full w-full object-contain" />
                  </div>
                ) : heroLogo.url && !render.showSplitPhoto ? (
                  <img
                    src={heroLogo.url}
                    alt={organizerName || 'Organizer logo'}
                    className={`${compact ? 'h-8 max-w-[7rem]' : 'h-11 max-w-[10rem]'} rounded-lg object-contain ${
                      render.isDark && heroLogo.kind === 'standard' ? 'bg-white p-1.5' : render.isDark ? 'bg-white/10 p-1.5' : ''
                    }`}
                  />
                ) : null}
                <BackToEvents light={render.isDark} to={backLinkTo} show={showBackLink} />
              </div>
            )}

            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              {status}
              {cfg.eyebrow_label ? (
                <span className={`inline-flex items-center rounded-full px-3 py-0.5 text-xs font-bold tracking-wide ${render.isDark ? 'bg-white/15 text-white' : 'bg-accent-100 text-accent-900'}`}>
                  {cfg.eyebrow_label}
                </span>
              ) : editionLabel ? (
                <span className={`inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold ${render.isDark ? 'bg-white/15 text-white/95' : 'bg-slate-100 text-slate-700'}`}>
                  {editionLabel}
                </span>
              ) : null}
            </div>

            <div className={render.showSplitPhoto ? '' : 'border-l-4 border-accent-400 pl-4 sm:pl-5'}>
              <Heading
                className={
                  compact
                    ? `break-words font-theme-heading text-xl font-extrabold tracking-tight sm:text-2xl ${render.isDark ? 'text-white' : 'text-slate-900'}`
                    : `break-words font-theme-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl ${render.isDark ? 'text-white' : 'text-slate-900'}`
                }
              >
                {title}
              </Heading>

              {eventLine && (
                <p className={`${compact ? 'mt-2 text-xs' : 'mt-3 text-base sm:text-lg'} font-medium ${render.isDark ? 'text-white/90' : 'text-slate-600'}`}>
                  {eventLine}
                </p>
              )}
            </div>

            {action && <div className={`${compact ? 'mt-4' : 'mt-6'} flex flex-wrap items-center gap-3`}>{action}</div>}
          </div>

          {render.showSplitPhoto && photoUrl && (
            <div className="relative">
              <div
                className={`overflow-hidden ${compact ? 'rounded-2xl p-2' : 'rounded-[28px] p-3 sm:p-4'} ${
                  render.isDark
                    ? 'bg-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.28)] ring-2 ring-accent-300/35 backdrop-blur-sm'
                    : 'border border-slate-200 bg-white shadow-md'
                }`}
              >
                <div className={`aspect-[16/10] w-full overflow-hidden ${compact ? 'rounded-xl' : 'rounded-[20px]'} bg-white`}>
                  <img
                    src={photoUrl}
                    alt={`${title} event flyer`}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RegistrationProgress({ label, percent, isDark, centered = false }: NonNullable<TournamentThemeHeroProps['progress']> & { isDark: boolean; centered?: boolean }) {
  if (percent == null) return null;

  return (
    <div className={`mt-6 max-w-md border-t pt-4 ${centered ? 'mx-auto text-left' : ''} ${isDark ? 'border-white/20' : 'border-slate-200'}`}>
      <div className={`flex items-center justify-between gap-3 text-xs font-bold uppercase tracking-wider ${isDark ? 'text-white/90' : 'text-slate-700'}`}>
        <span>Registration progress</span>
        <span className={isDark ? 'text-accent-300' : 'text-brand-700'}>{percent}%</span>
      </div>
      <svg
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        className="mt-2 block h-2 w-full overflow-hidden rounded-full"
        role="meter"
        aria-label="Registration progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={label}
      >
        <rect width="100" height="4" fill={isDark ? 'white' : '#cbd5e1'} fillOpacity={isDark ? '.2' : '1'} />
        <rect width="100" height="4" className={isDark ? 'fill-accent-300' : 'fill-brand-600'} transform={`scale(${percent / 100} 1)`} />
      </svg>
      <p className={`mt-2 text-sm ${isDark ? 'text-white/85' : 'text-slate-600'}`}>{label}</p>
    </div>
  );
}

/**
 * Varsity Crest (maps crest-classic):
 * Respects configured surface/artwork and collapses gracefully when no crest/photo is uploaded.
 */
export function CrestClassicHero({
  pack,
  homepageConfig,
  title,
  organizerName,
  edition,
  eventLine,
  status,
  action,
  showBackLink = true,
  backLinkTo = '/',
  logoUrl,
  organizationLogoUrl,
  reversedLogoUrl,
  emblemUrl,
  photoUrl,
  progress,
  compact = false,
  headingTag = 'h1',
}: TournamentThemeHeroProps) {
  const Heading = headingTag;
  const cfg = homepageConfig ?? resolveHomepageConfig(null, null, pack.id);
  const render = resolveEffectiveHeroRender(cfg, Boolean(photoUrl));
  const heroLogo = resolveHeroLogo({
    logoDisplay: cfg.logo_display,
    isDarkSurface: render.isDark,
    logoUrl,
    organizationLogoUrl,
    reversedLogoUrl,
  });
  const crest = render.showEmblem ? emblemUrl || heroLogo.url : null;
  const hasVisualPanel = Boolean(crest || render.showSplitPhoto || (render.showEmblem && photoUrl && !render.showFullBleedPhoto));
  const editionLabel = cfg.eyebrow_label || formatEdition(edition);

  return (
    <div className={`relative isolate overflow-hidden ${heroSurfaceClasses(render.surface, pack)}`}>
      {render.showFullBleedPhoto && photoUrl && (
        <>
          <img src={photoUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/45 to-black/30" />
        </>
      )}
      <div className={compact ? 'mx-auto max-w-6xl px-4 py-5' : 'mx-auto max-w-6xl px-4 pb-9 pt-3 sm:px-8 sm:pb-12'}>
        <BackToEvents light={render.isDark} to={backLinkTo} show={showBackLink} />
        <div className={`${showBackLink ? 'mt-2' : ''} min-w-0 rounded-none border-2 p-1.5 sm:p-2.5 ${render.isDark ? 'border-accent-400/65' : 'border-slate-300'}`}>
          <div
            className={`grid items-center gap-6 border ${compact ? 'p-4' : 'p-5 sm:p-8 lg:p-10'} ${
              render.isDark ? 'border-accent-300/30 bg-brand-950/35' : 'border-slate-200 bg-white/85'
            } ${hasVisualPanel ? (compact ? 'sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.6fr)] sm:gap-5' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] sm:gap-10') : ''}`}
          >
            {hasVisualPanel && (
              <div
                className={`relative isolate grid ${compact ? 'min-h-24 p-2.5' : 'min-h-44 p-4 sm:min-h-56'} place-items-center overflow-hidden border ${
                  render.isDark ? 'border-accent-300/35 bg-brand-900/90' : 'border-slate-200 bg-slate-50'
                }`}
              >
                {photoUrl && !render.showFullBleedPhoto && (
                  <img
                    src={photoUrl}
                    alt=""
                    className={`absolute inset-0 -z-10 h-full w-full ${
                      render.showSplitPhoto ? 'bg-white object-contain p-2' : 'object-cover opacity-50'
                    }`}
                  />
                )}
                {crest && !render.showSplitPhoto && (
                  <img
                    src={crest}
                    alt={emblemUrl ? 'Tournament crest' : organizerName || 'Organizer logo'}
                    className={`${compact ? 'h-16 w-16 p-1' : 'h-28 w-28 p-2 sm:h-36 sm:w-36'} object-contain ${
                      render.isDark && !emblemUrl && heroLogo.kind !== 'reversed' ? 'bg-white' : render.isDark ? 'bg-brand-950/80' : ''
                    }`}
                  />
                )}
              </div>
            )}

            <div
              className={`min-w-0 ${
                hasVisualPanel
                  ? `sm:border-l ${render.isDark ? 'sm:border-accent-300/30' : 'sm:border-slate-200'} ${compact ? 'sm:pl-5' : 'sm:pl-10'}`
                  : 'mx-auto max-w-3xl text-center'
              }`}
            >
              <div className={`mb-3 flex flex-wrap items-center gap-3 ${hasVisualPanel ? '' : 'justify-center'}`}>
                {status}
                {editionLabel && (
                  <span className={`inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] ${render.isDark ? 'text-accent-300' : 'text-brand-700'}`}>
                    {!hasVisualPanel && <span aria-hidden="true" className="h-px w-6 bg-accent-400/70" />}
                    {editionLabel}
                    {!hasVisualPanel && <span aria-hidden="true" className="h-px w-6 bg-accent-400/70" />}
                  </span>
                )}
              </div>
              <Heading
                className={
                  compact
                    ? `break-words font-theme-heading text-xl font-extrabold uppercase tracking-tight sm:text-2xl ${render.isDark ? 'text-white' : 'text-slate-900'}`
                    : render.isDark
                    ? pack.typography.tournamentTitleClass
                    : 'break-words font-theme-heading text-3xl font-extrabold uppercase tracking-tight text-slate-900 sm:text-4xl lg:text-5xl'
                }
              >
                {title}
              </Heading>
              <div
                aria-hidden="true"
                className={`mt-3 h-0.5 w-16 bg-accent-400 ${hasVisualPanel ? '' : 'mx-auto'}`}
              />
              {eventLine && <p className={`${compact ? 'mt-2.5 text-xs' : 'mt-3 text-base sm:text-lg'} ${render.isDark ? 'text-white/90' : 'text-slate-600'}`}>{eventLine}</p>}
              {action && (
                <div className={`${compact ? 'mt-4' : 'mt-6'} flex flex-wrap items-center gap-3 ${hasVisualPanel ? '' : 'justify-center'}`}>
                  {action}
                </div>
              )}
              {progress && <RegistrationProgress {...progress} isDark={render.isDark} centered={!hasVisualPanel} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Clean Editorial (maps default-clean):
 * Respects configured surface/artwork while defaulting to crisp white minimalist layout.
 */
export function DefaultCleanHero({
  pack,
  homepageConfig,
  title,
  organizerName,
  edition,
  eventLine,
  status,
  action,
  showBackLink = true,
  backLinkTo = '/',
  logoUrl,
  organizationLogoUrl,
  reversedLogoUrl,
  photoUrl,
  emblemUrl,
  compact = false,
  headingTag = 'h1',
}: TournamentThemeHeroProps) {
  const Heading = headingTag;
  const cfg = homepageConfig ?? resolveHomepageConfig(null, null, pack.id);
  const render = resolveEffectiveHeroRender(cfg, Boolean(photoUrl));
  const heroLogo = resolveHeroLogo({
    logoDisplay: cfg.logo_display,
    isDarkSurface: render.isDark,
    logoUrl,
    organizationLogoUrl,
    reversedLogoUrl,
  });
  const editionLabel = cfg.eyebrow_label || formatEdition(edition);

  return (
    <div
      className={`relative isolate overflow-hidden ${
        render.surface === 'light_airy' ? 'border-b border-neutral-200 bg-white text-slate-900' : heroSurfaceClasses(render.surface, pack)
      }`}
    >
      {render.showFullBleedPhoto && photoUrl && (
        <>
          <img src={photoUrl} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/40 to-black/25" />
        </>
      )}
      <div className={compact ? 'mx-auto max-w-5xl px-5 py-6' : 'mx-auto max-w-5xl px-4 pb-10 pt-3 sm:px-6 lg:px-8 lg:pb-14'}>
        <BackToEvents light={render.isDark} to={backLinkTo} show={showBackLink} />
        <div className={`${showBackLink ? 'mt-4' : ''} grid items-center gap-6 ${render.showSplitPhoto ? 'md:grid-cols-[1fr_0.95fr]' : 'max-w-3xl'}`}>
          <div className="min-w-0">
            {(heroLogo.url || (emblemUrl && render.showEmblem)) && (
              <img
                src={heroLogo.url || emblemUrl || undefined}
                alt={heroLogo.url ? organizerName || 'Organizer logo' : 'Tournament emblem'}
                className={`${compact ? 'mb-3 h-8 max-w-[8rem]' : 'mb-5 h-12 max-w-[12rem]'} object-contain object-left ${
                  render.isDark && heroLogo.kind === 'standard' ? 'rounded-lg bg-white p-1.5' : ''
                }`}
              />
            )}
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              {status}
              {editionLabel && (
                <span className={`text-xs font-semibold uppercase tracking-[0.14em] ${render.isDark ? 'text-white/85' : 'text-brand-700'}`}>
                  {editionLabel}
                </span>
              )}
            </div>
            <Heading
              className={
                compact
                  ? `break-words font-theme-heading text-xl font-semibold tracking-tight sm:text-2xl ${render.isDark ? 'text-white' : 'text-slate-900'}`
                  : render.isDark
                  ? 'break-words font-theme-heading text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-5xl'
                  : pack.typography.tournamentTitleClass
              }
            >
              {title}
            </Heading>
            {eventLine && <p className={`${compact ? 'mt-2 text-xs' : 'mt-3 text-base sm:text-lg'} ${render.isDark ? 'text-white/85' : 'text-slate-600'}`}>{eventLine}</p>}
            {action && <div className={`${compact ? 'mt-4' : 'mt-6'} flex flex-wrap items-center gap-3`}>{action}</div>}
          </div>
          {render.showSplitPhoto && photoUrl && (
            <div className={`overflow-hidden rounded-2xl p-2 shadow-sm ${render.isDark ? 'bg-white/15 ring-1 ring-white/25' : 'border border-neutral-200 bg-neutral-50'}`}>
              <img
                src={photoUrl}
                alt={`${title} event artwork`}
                className="aspect-[16/10] w-full rounded-xl bg-white object-contain"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
