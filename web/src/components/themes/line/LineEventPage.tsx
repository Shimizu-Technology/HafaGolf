import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, type PricedSponsorTier, type Tournament } from '../../../services/api';
import { LineSponsorList } from './LineSponsorList';
import { LineSchedule } from './LineSchedule';
import { PublicSponsors } from '../../PublicSponsors';
import { isSectionEnabled, resolveEffectiveHeroRender, type ResolvedHomepageConfig } from '../../../utils/homepageConfig';
import type { ThemePackDefinition } from '../../../utils/themePacks';
import type { TournamentPublicStatus } from '../../../utils/tournamentStatus';
import { LineButton, LineFooter, LineOpeningArtwork, LineSection, LineTextLink, LineTopBar } from './LinePrimitives';
import { HoleCard, ScorecardFacts } from './Scorecard';
import { LineTierTable } from './LineTierTable';
import { buildEventFacts, buildFaq, lineNavLinks, findHoleTier, formatExplainer, holeTierCaption } from './lineContent';

export interface LineEventLinks {
  hub: string;
  event: string;
  register: string;
  sponsor: string;
  donate: string;
  raffle: string;
}

export interface LineOrgInfo {
  name?: string | null;
  description?: string | null;
  payment_mode?: Tournament['payment_mode'] | null;
  settings?: { homepage_mission?: string | null } | null;
}

interface LineEventPageProps {
  tournament: Tournament;
  organization: LineOrgInfo | null;
  pack: ThemePackDefinition;
  status: TournamentPublicStatus;
  logoUrl: string | null;
  photoUrl: string | null;
  organizationPhotoUrl?: string | null;
  links: LineEventLinks;
  registerCtaLabel: string;
  isWaitlistOnly: boolean;
  progress?: { label: string; percent: number | null; secondaryLabel?: string | null };
  homepageConfig: ResolvedHomepageConfig;
}

/** crest-classic event page: one opening, then the day, play, sponsor, give and questions. */
export function LineEventPage({
  tournament,
  organization,
  pack,
  status,
  logoUrl,
  photoUrl,
  organizationPhotoUrl,
  links,
  registerCtaLabel,
  isWaitlistOnly,
  progress,
  homepageConfig,
}: LineEventPageProps) {
  const [tiers, setTiers] = useState<PricedSponsorTier[]>([]);
  const sponsorEnabled = Boolean(tournament.features?.sponsor_checkout);
  const donationsEnabled = Boolean(tournament.features?.donations);
  const showActions = isSectionEnabled(homepageConfig, 'action_cards');
  const showDetails = isSectionEnabled(homepageConfig, 'event_details_card');
  const showRaffle = tournament.raffle_enabled && isSectionEnabled(homepageConfig, 'raffle_spotlight');
  const showDonationAction = showActions && donationsEnabled;

  // Tier data only feeds sections below the opening, so fetch it once the
  // browser is idle instead of competing with the first paint.
  useEffect(() => {
    if (!sponsorEnabled) return;
    let cancelled = false;
    const load = () => {
      api
        .getSponsorTiers(tournament.id)
        .then((res) => {
          if (!cancelled) setTiers(res.sponsor_tiers || []);
        })
        .catch(() => {
          if (!cancelled) setTiers([]);
        });
    };
    const useIdle = typeof window.requestIdleCallback === 'function';
    const handle = useIdle
      ? window.requestIdleCallback(load, { timeout: 1500 })
      : window.setTimeout(load, 0);
    return () => {
      cancelled = true;
      if (useIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [sponsorEnabled, tournament.id]);

  const missionOpening = pack.line?.opening === 'mission';
  const heroArtwork = resolveEffectiveHeroRender(homepageConfig, Boolean(photoUrl));
  const heroBackground = missionOpening && heroArtwork.showFullBleedPhoto ? photoUrl : null;
  const openingArtwork = missionOpening && (heroBackground || homepageConfig.artwork_display === 'none') ? null : photoUrl;
  const mission = pack.line?.opening === 'mission' ? organization?.settings?.homepage_mission || organization?.description : null;
  const orgName = organization?.name || tournament.name;
  const nav = lineNavLinks(tournament, links);
  const facts = buildEventFacts(tournament);
  const explainer = formatExplainer(tournament);
  const holeTier = findHoleTier(tiers);
  const faq = buildFaq(tournament, sponsorEnabled ? tiers : [], status.isPreOpen ? status.label : null, {
    organizationPaymentMode: organization?.payment_mode,
    showContact: isSectionEnabled(homepageConfig, 'contact_bar'),
  });
  const schedule = (showDetails ? tournament.event_schedule || '' : '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const storyPhotos = isSectionEnabled(homepageConfig, 'story_strip')
    ? (tournament.story_photos || []).filter((photo) => photo?.url).slice(0, 3)
    : [];
  const lead = showDetails ? tournament.tournament_info || organization?.description : null;
  const edition = tournament.edition?.trim();

  const primary = tournament.can_register
    ? { to: links.register, label: registerCtaLabel }
    : status.isPreOpen && sponsorEnabled
    ? { to: links.sponsor, label: 'Become a sponsor' }
    : missionOpening && showRaffle
    ? { to: links.raffle, label: 'View raffle' }
    : null;
  const secondary = tournament.can_register
    ? sponsorEnabled
      ? { to: links.sponsor, label: 'Sponsor the tournament' }
      : null
    : donationsEnabled
    ? { to: links.donate, label: 'Donate' }
    : null;

  let section = 0;
  const nextNumber = () => String(++section).padStart(2, '0');

  return (
    <div data-line-skin={pack.line?.skin} className="line-root min-h-screen" data-theme-pack={pack.id} data-line-page="event">
      <header
        className={heroBackground ? 'relative isolate bg-[color:var(--line-brand)] text-white' : 'bg-[color:var(--line-brand)] text-white'}
        data-hero-variant={missionOpening ? 'line' : 'crest'}
        data-artwork-display={missionOpening ? homepageConfig.artwork_display : undefined}
      >
        {heroBackground && (
          <>
            <img src={heroBackground} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
            <div className="absolute inset-0 -z-10 bg-[color:var(--line-deepest)] opacity-80" aria-hidden="true" />
          </>
        )}
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <LineTopBar orgName={orgName} logoUrl={logoUrl} homeTo={links.hub} links={nav} />
          <div className="grid gap-8 pb-10 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:pb-14">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {edition && <p className="line-label m-0 text-[color:var(--line-accent)]">{edition}</p>}
                <p className="line-label m-0 inline-flex items-center gap-2 text-white/80" data-status-pill={status.tone}>
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[color:var(--line-accent)]" />
                  {status.label}
                </p>
              </div>
              <h1 className="line-display mt-4 break-words text-[3.4rem] sm:text-7xl lg:text-[5.75rem]">{tournament.name}</h1>
              {mission && <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/90">{mission}</p>}
              {tournament.location_name && (
                <p className="mt-5 text-lg text-white/80">
                  {tournament.location_name}
                  {tournament.location_address && <span className="block text-base text-[color:var(--line-on-brand-secondary)]">{tournament.location_address}</span>}
                </p>
              )}
              {(primary || secondary) && (
                <div className="mt-7 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-6">
                  {primary && (
                    <LineButton to={primary.to} variant={isWaitlistOnly && tournament.can_register ? 'ghost-light' : 'accent'}>
                      {primary.label}
                    </LineButton>
                  )}
                  {secondary && (
                    <LineTextLink to={secondary.to} className="justify-center text-white decoration-white/40 sm:justify-start">
                      {secondary.label}
                    </LineTextLink>
                  )}
                </div>
              )}
            </div>
            {(!missionOpening || openingArtwork) && (
              <LineOpeningArtwork logoUrl={logoUrl} orgName={orgName} photoUrl={openingArtwork} photoAlt={tournament.name} showBadge={!missionOpening} photoFirst={!missionOpening} isPhotograph={Boolean(organizationPhotoUrl && openingArtwork === organizationPhotoUrl)} />
            )}
          </div>
          {isSectionEnabled(homepageConfig, 'key_stats_bar') && (
            <div className="pb-10 sm:pb-14">
              <ScorecardFacts facts={facts} />
              {progress && progress.percent != null && (
                <div className="mt-5">
                  <div className="flex items-center justify-between text-sm text-white/80">
                    <span>{progress.label}</span>
                    <span className="line-num text-base">{progress.percent}%</span>
                  </div>
                  <div
                    role="meter"
                    aria-label="Registration progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress.percent}
                    className="mt-2 h-1 overflow-hidden bg-white/15"
                  >
                    <div className="h-full origin-left bg-[color:var(--line-accent)]" style={{ transform: `scaleX(${progress.percent / 100})` }} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <main>
        {(lead || schedule.length > 0 || storyPhotos.length > 0) && (
          <LineSection id="the-day" number={nextNumber()} title="The day">
            {lead && <p className="max-w-3xl text-xl leading-relaxed text-[color:var(--line-ink)] sm:text-2xl">{lead}</p>}
            {schedule.length > 0 && (
              <LineSchedule schedule={schedule} showTrail={pack.line?.signature === 'mission-marker'} />
            )}
            {storyPhotos.length > 0 && (
              <div className="mt-10 grid gap-4 sm:grid-cols-3" data-photo-slot="story-photos">
                {storyPhotos.map((photo) => (
                  <figure key={photo.url} className="m-0">
                    <img src={photo.url} alt={photo.caption || ''} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                    {photo.caption && <figcaption className="mt-2 text-sm line-muted">{photo.caption}</figcaption>}
                  </figure>
                ))}
              </div>
            )}
          </LineSection>
        )}

        {(showDetails || showActions) && (
          <LineSection id="play" number={nextNumber()} title="Play" ground="deep">
            {showDetails && (
              <>
                <div className="max-w-2xl space-y-3 text-lg text-white/85">
                  {tournament.format_name && (
                    <p className="line-heading text-3xl text-[color:var(--line-accent)]">{tournament.format_name}</p>
                  )}
                  {explainer.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
                {(!missionOpening || holeTier) && (
                  <div className="mt-10">
                    <HoleCard
                      totalHoles={tournament.total_holes}
                      signature={pack.line?.signature === 'shotgun-line'}
                      tone="deep"
                      caption={holeTierCaption(holeTier, tournament.total_holes)}
                    />
                  </div>
                )}
              </>
            )}
            {showActions && (
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                {tournament.can_register ? (
                  <LineButton to={links.register} variant="accent">
                    {registerCtaLabel}
                  </LineButton>
                ) : (
                  <p className="line-label m-0 text-white/75">{status.label}</p>
                )}
                {holeTier && !holeTier.sold_out && sponsorEnabled && (
                  <LineTextLink to={links.sponsor} className="text-white decoration-white/40">
                    Sponsor a hole
                  </LineTextLink>
                )}
              </div>
            )}
          </LineSection>
        )}

        {showActions && sponsorEnabled && (
          <LineSection id="sponsor" number={nextNumber()} title="Sponsor">
            <p className="max-w-2xl text-lg line-muted">Pick a tier, see what it includes, and reserve it online.</p>
            {tiers.length > 0 && (
              <div className="mt-8">
                <LineTierTable tiers={tiers} />
              </div>
            )}
            <div className="mt-8">
              <LineButton to={links.sponsor} variant="brand">
                Choose a sponsorship
              </LineButton>
            </div>
          </LineSection>
        )}

        {isSectionEnabled(homepageConfig, 'sponsor_wall') && (missionOpening
          ? tournament.show_public_sponsors !== false && Boolean(tournament.sponsors?.length)
            && <LineSponsorList tournament={tournament} number={nextNumber()} />
          : <PublicSponsors tournament={tournament} pack={pack} />)}

        {(showDonationAction || showRaffle) && (
          <LineSection id="give" number={nextNumber()} title="Give" ground="paper-2">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <div className="max-w-2xl space-y-3 text-lg">
                {showDonationAction && <p>Can't play this year? Give directly online.</p>}
                {showDonationAction && tournament.allow_check && tournament.checks_payable_to && (
                  <p className="line-muted">
                    Giving by check? Make it payable to{' '}
                    <strong className="font-semibold text-[color:var(--line-ink)]">{tournament.checks_payable_to}</strong>.
                  </p>
                )}
                {showRaffle && (
                  <p>
                    <LineTextLink to={links.raffle}>See the raffle prizes</LineTextLink>
                  </p>
                )}
              </div>
              {showDonationAction && (
                <LineButton to={links.donate} variant="brand">
                  Donate
                </LineButton>
              )}
            </div>
          </LineSection>
        )}

        {faq.length > 0 && (
          <LineSection id="questions" number={nextNumber()} title="Questions">
            <div className="max-w-3xl border-t border-[color:var(--line-rule-strong)]">
              {faq.map((item) => (
                <details key={item.question} className="line-faq border-b border-[color:var(--line-rule-strong)]">
                  <summary className="flex min-h-[56px] items-center justify-between gap-4 py-3 text-lg font-semibold">
                    <span>{item.question}</span>
                    <Plus className="line-faq__icon h-5 w-5 shrink-0 text-[color:var(--line-brand)]" aria-hidden="true" />
                  </summary>
                  <p className="pb-5 pr-8 text-base line-muted">{item.answer}</p>
                </details>
              ))}
            </div>
          </LineSection>
        )}
      </main>

      <LineFooter
        orgName={orgName}
        logoUrl={logoUrl}
        description={organization?.description}
        homeTo={links.hub}
        links={nav}
      />
    </div>
  );
}
