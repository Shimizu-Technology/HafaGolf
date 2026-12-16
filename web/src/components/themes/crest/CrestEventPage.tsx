import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, type PricedSponsorTier, type Tournament } from '../../../services/api';
import { PublicSponsors } from '../../PublicSponsors';
import { isSectionEnabled, type ResolvedHomepageConfig } from '../../../utils/homepageConfig';
import type { ThemePackDefinition } from '../../../utils/themePacks';
import type { TournamentPublicStatus } from '../../../utils/tournamentStatus';
import { CrestButton, CrestEmblem, CrestFooter, CrestSection, CrestTextLink, CrestTopBar } from './CrestPrimitives';
import { HoleCard, ScorecardFacts } from './Scorecard';
import { CrestTierTable } from './CrestTierTable';
import { buildEventFacts, buildFaq, crestNavLinks, findHoleTier, formatExplainer, holeTierCaption } from './crestContent';

export interface CrestEventLinks {
  hub: string;
  event: string;
  register: string;
  sponsor: string;
  donate: string;
  raffle: string;
}

export interface CrestOrgInfo {
  name?: string | null;
  description?: string | null;
  payment_mode?: Tournament['payment_mode'] | null;
}

interface CrestEventPageProps {
  tournament: Tournament;
  organization: CrestOrgInfo | null;
  pack: ThemePackDefinition;
  status: TournamentPublicStatus;
  logoUrl: string | null;
  photoUrl: string | null;
  links: CrestEventLinks;
  registerCtaLabel: string;
  isWaitlistOnly: boolean;
  progress?: { label: string; percent: number | null; secondaryLabel?: string | null };
  homepageConfig: ResolvedHomepageConfig;
}

/** crest-classic event page: one opening, then the day, play, sponsor, give and questions. */
export function CrestEventPage({
  tournament,
  organization,
  pack,
  status,
  logoUrl,
  photoUrl,
  links,
  registerCtaLabel,
  isWaitlistOnly,
  progress,
  homepageConfig,
}: CrestEventPageProps) {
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

  const orgName = organization?.name || tournament.name;
  const nav = crestNavLinks(tournament, links);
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
    <div className="crest-root min-h-screen" data-theme-pack={pack.id} data-crest-page="event">
      <header className="bg-[color:var(--crest-maroon)] text-white" data-hero-variant="crest">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <CrestTopBar orgName={orgName} logoUrl={logoUrl} homeTo={links.hub} links={nav} />
          <div className="grid gap-8 pb-10 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:pb-14">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {edition && <p className="crest-label m-0 text-[color:var(--crest-gold)]">{edition}</p>}
                <p className="crest-label m-0 inline-flex items-center gap-2 text-white/80" data-status-pill={status.tone}>
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[color:var(--crest-gold)]" />
                  {status.label}
                </p>
              </div>
              <h1 className="crest-display mt-4 break-words text-[3.4rem] sm:text-7xl lg:text-[5.75rem]">{tournament.name}</h1>
              {tournament.location_name && (
                <p className="mt-5 text-lg text-white/80">
                  {tournament.location_name}
                  {tournament.location_address && <span className="block text-base text-white/60">{tournament.location_address}</span>}
                </p>
              )}
              {(primary || secondary) && (
                <div className="mt-7 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-6">
                  {primary && (
                    <CrestButton to={primary.to} variant={isWaitlistOnly && tournament.can_register ? 'ghost-light' : 'gold'}>
                      {primary.label}
                    </CrestButton>
                  )}
                  {secondary && (
                    <CrestTextLink to={secondary.to} className="justify-center text-white decoration-white/40 sm:justify-start">
                      {secondary.label}
                    </CrestTextLink>
                  )}
                </div>
              )}
            </div>
            <div className="order-first lg:order-none" data-photo-slot="event-photo">
              {photoUrl ? (
                <div className="relative overflow-hidden border border-[color:var(--crest-gold-soft)]">
                  <img src={photoUrl} alt={`${tournament.name}`} className="aspect-[4/3] w-full object-cover" />
                  <span className="absolute bottom-3 left-3 bg-[color:var(--crest-maroon)] p-1.5">
                    <CrestEmblem logoUrl={logoUrl} name={orgName} size="md" decorative />
                  </span>
                </div>
              ) : (
                <div className="flex items-center lg:justify-center lg:border lg:border-[color:var(--crest-gold-soft)] lg:p-2">
                  <div className="lg:flex lg:aspect-square lg:w-full lg:items-center lg:justify-center lg:border lg:border-[color:var(--crest-gold-soft)]">
                    <CrestEmblem logoUrl={logoUrl} name={orgName} size="xl" className="!h-28 !w-28 sm:!h-36 sm:!w-36 lg:!h-64 lg:!w-64" />
                  </div>
                </div>
              )}
            </div>
          </div>
          {isSectionEnabled(homepageConfig, 'key_stats_bar') && (
            <div className="pb-10 sm:pb-14">
              <ScorecardFacts facts={facts} />
              {progress && progress.percent != null && (
                <div className="mt-5">
                  <div className="flex items-center justify-between text-sm text-white/80">
                    <span>{progress.label}</span>
                    <span className="crest-num text-base">{progress.percent}%</span>
                  </div>
                  <div
                    role="meter"
                    aria-label="Registration progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress.percent}
                    className="mt-2 h-1 overflow-hidden bg-white/15"
                  >
                    <div className="h-full origin-left bg-[color:var(--crest-gold)]" style={{ transform: `scaleX(${progress.percent / 100})` }} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <main>
        {(lead || schedule.length > 0 || storyPhotos.length > 0) && (
          <CrestSection id="the-day" number={nextNumber()} title="The day">
            {lead && <p className="max-w-3xl text-xl leading-relaxed text-[color:var(--crest-ink)] sm:text-2xl">{lead}</p>}
            {schedule.length > 0 && (
              <ol className="mt-8 max-w-2xl list-none divide-y divide-[color:var(--crest-line)] border-y border-[color:var(--crest-line)] p-0">
                {schedule.map((line, index) => (
                  <li key={index} className="py-3 text-base">
                    {line}
                  </li>
                ))}
              </ol>
            )}
            {storyPhotos.length > 0 && (
              <div className="mt-10 grid gap-4 sm:grid-cols-3" data-photo-slot="story-photos">
                {storyPhotos.map((photo) => (
                  <figure key={photo.url} className="m-0">
                    <img src={photo.url} alt={photo.caption || ''} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                    {photo.caption && <figcaption className="mt-2 text-sm crest-muted">{photo.caption}</figcaption>}
                  </figure>
                ))}
              </div>
            )}
          </CrestSection>
        )}

        {(showDetails || showActions) && (
          <CrestSection id="play" number={nextNumber()} title="Play" ground="deep">
            {showDetails && (
              <>
                <div className="max-w-2xl space-y-3 text-lg text-white/85">
                  {tournament.format_name && (
                    <p className="crest-heading text-3xl text-[color:var(--crest-gold)]">{tournament.format_name}</p>
                  )}
                  {explainer.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
                <div className="mt-10">
                  <HoleCard
                    totalHoles={tournament.total_holes}
                    signature
                    tone="deep"
                    caption={holeTierCaption(holeTier, tournament.total_holes)}
                  />
                </div>
              </>
            )}
            {showActions && (
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                {tournament.can_register ? (
                  <CrestButton to={links.register} variant="gold">
                    {registerCtaLabel}
                  </CrestButton>
                ) : (
                  <p className="crest-label m-0 text-white/75">{status.label}</p>
                )}
                {holeTier && !holeTier.sold_out && sponsorEnabled && (
                  <CrestTextLink to={links.sponsor} className="text-white decoration-white/40">
                    Sponsor a hole
                  </CrestTextLink>
                )}
              </div>
            )}
          </CrestSection>
        )}

        {showActions && sponsorEnabled && (
          <CrestSection id="sponsor" number={nextNumber()} title="Sponsor">
            <p className="max-w-2xl text-lg crest-muted">Pick a tier, see what it includes, and reserve it online.</p>
            {tiers.length > 0 && (
              <div className="mt-8">
                <CrestTierTable tiers={tiers} />
              </div>
            )}
            <div className="mt-8">
              <CrestButton to={links.sponsor} variant="maroon">
                Choose a sponsorship
              </CrestButton>
            </div>
          </CrestSection>
        )}

        {isSectionEnabled(homepageConfig, 'sponsor_wall') && <PublicSponsors tournament={tournament} pack={pack} />}

        {(showDonationAction || showRaffle) && (
          <CrestSection id="give" number={nextNumber()} title="Give" ground="paper-2">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <div className="max-w-2xl space-y-3 text-lg">
                {showDonationAction && <p>Can't play this year? Give directly online.</p>}
                {showDonationAction && tournament.allow_check && tournament.checks_payable_to && (
                  <p className="crest-muted">
                    Giving by check? Make it payable to{' '}
                    <strong className="font-semibold text-[color:var(--crest-ink)]">{tournament.checks_payable_to}</strong>.
                  </p>
                )}
                {showRaffle && (
                  <p>
                    <CrestTextLink to={links.raffle}>See the raffle prizes</CrestTextLink>
                  </p>
                )}
              </div>
              {showDonationAction && (
                <CrestButton to={links.donate} variant="maroon">
                  Donate
                </CrestButton>
              )}
            </div>
          </CrestSection>
        )}

        {faq.length > 0 && (
          <CrestSection id="questions" number={nextNumber()} title="Questions">
            <div className="max-w-3xl border-t border-[color:var(--crest-line-strong)]">
              {faq.map((item) => (
                <details key={item.question} className="crest-faq border-b border-[color:var(--crest-line-strong)]">
                  <summary className="flex min-h-[56px] items-center justify-between gap-4 py-3 text-lg font-semibold">
                    <span>{item.question}</span>
                    <Plus className="crest-faq__icon h-5 w-5 shrink-0 text-[color:var(--crest-maroon)]" aria-hidden="true" />
                  </summary>
                  <p className="pb-5 pr-8 text-base crest-muted">{item.answer}</p>
                </details>
              ))}
            </div>
          </CrestSection>
        )}
      </main>

      <CrestFooter
        orgName={orgName}
        logoUrl={logoUrl}
        description={organization?.description}
        homeTo={links.hub}
        links={nav}
      />
    </div>
  );
}
