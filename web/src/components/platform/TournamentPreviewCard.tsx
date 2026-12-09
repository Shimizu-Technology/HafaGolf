import type { CSSProperties } from 'react';
import { Flag, Handshake, Ticket } from 'lucide-react';
import { buildBrandingCssVariables, resolveTournamentBranding } from '../../utils/branding';
import { resolveEffectiveHeroRender, resolveHomepageConfig } from '../../utils/homepageConfig';
import { THEME_PACKS } from '../../utils/themePacks';
import { CharityBrightHero, CrestClassicHero, MemorialFormalHero } from '../themes/TournamentHeroes';
import { StatusPill } from '../ui/PublicPrimitives';
import type { SampleTournamentStyle } from './sampleData';

/**
 * Renders the real public TournamentHero component for each theme pack with scoped brand CSS
 * variables so the platform homepage preview stays faithful to live tournament pages.
 */
export function TournamentPreviewCard({ style }: { style: SampleTournamentStyle }) {
  const pack = THEME_PACKS[style.packId];
  const branding = resolveTournamentBranding(
    {
      name: style.tournamentName,
      primary_color: style.brandPrimary,
      accent_color: style.brandAccent,
      settings: { theme_preset: style.packId },
    },
    { theme_preset: style.packId, use_org_branding: true }
  );
  const scopedVars = buildBrandingCssVariables(branding) as CSSProperties;
  const homepageConfig = resolveHomepageConfig(
    null,
    { eyebrow_label: style.eyebrow },
    style.packId
  );
  const effectiveHero = resolveEffectiveHeroRender(homepageConfig, false);
  const filled = Math.round((style.teamsRegistered / style.teamCapacity) * 100);

  const heroCta = (
    <span
      aria-hidden="true"
      className={
        effectiveHero.isDark
          ? `inline-flex min-h-[36px] items-center gap-1.5 px-4 text-xs font-semibold ${
              style.packId === 'crest-classic'
                ? 'rounded-sm bg-white text-brand-900'
                : 'rounded-full bg-white text-brand-700'
            }`
          : `inline-flex min-h-[36px] items-center gap-1.5 px-4 text-xs font-semibold ${
              style.packId === 'memorial-formal'
                ? 'rounded-lg bg-brand-800 text-white'
                : 'rounded-full bg-brand-600 text-white'
            }`
      }
    >
      <Flag className="h-3.5 w-3.5" />
      {style.ctaLabel}
    </span>
  );

  const commonHeroProps = {
    pack,
    homepageConfig,
    title: style.tournamentName,
    organizerName: style.tournamentName,
    edition: style.edition,
    eventLine: `${style.dateLabel} · ${style.formatLabel}`,
    status: <StatusPill label="Registration Open" tone="open" onDark={effectiveHero.isDark} />,
    action: heroCta,
    showBackLink: false,
    compact: true,
    headingTag: 'h3' as const,
  };

  return (
    <article
      aria-label={`Sample ${style.label.toLowerCase()} tournament page: ${style.tournamentName}`}
      data-preview-pack={style.packId}
      style={scopedVars}
      className="overflow-hidden rounded-2xl border border-black/10 bg-white text-slate-900 shadow-[0_30px_60px_-28px_rgba(11,59,46,0.45),0_10px_24px_-12px_rgba(17,24,39,0.18)]"
    >
      <div className="pointer-events-none select-none" data-hero-variant={pack.hero.variant}>
        {style.packId === 'memorial-formal' && (
          <MemorialFormalHero
            {...commonHeroProps}
            tributeTitle={style.eyebrow}
          />
        )}
        {style.packId === 'charity-bright' && (
          <CharityBrightHero {...commonHeroProps} />
        )}
        {style.packId === 'crest-classic' && (
          <CrestClassicHero
            {...commonHeroProps}
            progress={{
              label: `${style.teamsRegistered} of ${style.teamCapacity} teams registered`,
              percent: filled,
            }}
          />
        )}
      </div>

      <div className="space-y-3.5 border-t border-slate-100 bg-white px-5 py-4">
        {style.packId !== 'crest-classic' && (
          <div>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium text-slate-700">Teams registered</span>
              <span className="tabular-nums font-semibold text-slate-900">
                {style.teamsRegistered} of {style.teamCapacity}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${filled}%` }} />
            </div>
          </div>
        )}

        <ul className="space-y-2 text-xs text-slate-600">
          <li className="flex items-start gap-2">
            <Handshake aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-700" />
            <span>
              <span className="font-semibold text-slate-900">{style.sponsorTier}:</span> {style.sponsorName}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Ticket aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-700" />
            <span>{style.raffleHighlight}</span>
          </li>
        </ul>

        <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
          <span className="ph-ui font-medium text-slate-700">{pack.name} theme</span>
          <span>Live page layout</span>
        </div>
      </div>
    </article>
  );
}
