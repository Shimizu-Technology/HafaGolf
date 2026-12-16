import { Link } from 'react-router-dom';
import { ArrowRight, Mail, Phone } from 'lucide-react';
import { PublicSponsors } from '../../PublicSponsors';
import type { Tournament } from '../../../services/api';
import type { ThemePackDefinition } from '../../../utils/themePacks';
import { getTournamentPublicStatus } from '../../../utils/tournamentStatus';
import { withPreservedOrgParam } from '../../../utils/homepageConfig';
import { CrestButton, CrestEmblem, CrestFooter, CrestSection, CrestTopBar, type CrestNavLink } from './CrestPrimitives';
import { crestDateParts, readableFee } from './crestContent';

interface CrestLandingOrg {
  name: string;
  slug: string;
  description?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website_url?: string | null;
  primary_host?: string | null;
  settings?: { homepage_tagline?: string | null; homepage_mission?: string | null } | null;
}

interface CrestLandingProps {
  organization: CrestLandingOrg;
  tournaments: Tournament[];
  pack: ThemePackDefinition;
  logoUrl: string | null;
  bannerUrl: string | null;
  search: string;
  error?: string | null;
  featuredSponsors: Tournament | null;
}

function isOwnSite(url?: string | null, primaryHost?: string | null): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (primaryHost && host === primaryHost.toLowerCase()) return true;
    return typeof window !== 'undefined' && host === window.location.hostname.toLowerCase();
  } catch {
    return false;
  }
}

/** crest-classic organization home: crest opening, a dated list of events, contact, footer. */
export function CrestLanding({ organization, tournaments, pack, logoUrl, bannerUrl, search, error, featuredSponsors }: CrestLandingProps) {
  const featured = tournaments.find((t) => t.status === 'open' || t.status === 'in_progress') || tournaments[0];
  const lead = organization.settings?.homepage_tagline || organization.description || null;
  const mission = organization.settings?.homepage_mission || null;
  const homeTo = withPreservedOrgParam('/', search);
  const nav: CrestNavLink[] = featured
    ? [
        { label: 'The event', to: withPreservedOrgParam(`/${featured.slug}`, search) },
        ...(featured.features?.sponsor_checkout
          ? [{ label: 'Sponsor', to: withPreservedOrgParam(`/${organization.slug}/tournaments/${featured.slug}/sponsor`, search) }]
          : []),
        ...(featured.features?.donations
          ? [{ label: 'Donate', to: withPreservedOrgParam(`/${organization.slug}/tournaments/${featured.slug}/donate`, search) }]
          : []),
      ]
    : [];
  const website = organization.website_url && !isOwnSite(organization.website_url, organization.primary_host) ? organization.website_url : null;
  const hasContact = Boolean(organization.contact_email || organization.contact_phone || website);

  return (
    <div className="crest-root min-h-screen" data-theme-pack={pack.id} data-crest-page="home">
      <header
        className="relative bg-[color:var(--crest-maroon)] text-white"
        data-hero-variant="crest"
        data-photo-slot="org-banner"
      >
        {bannerUrl && (
          <>
            <img src={bannerUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ background: 'rgb(var(--brand-600-rgb) / 0.86)' }}
            />
          </>
        )}
        <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
          <CrestTopBar orgName={organization.name} logoUrl={logoUrl} homeTo={homeTo} links={nav} />
          <div className="grid gap-8 pb-14 pt-10 sm:pb-20 sm:pt-16 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-14">
            <CrestEmblem logoUrl={logoUrl} name={organization.name} size="xl" className="!h-32 !w-32 sm:!h-44 sm:!w-44 lg:!h-56 lg:!w-56" />
            <div className="min-w-0">
              <h1 className="crest-display break-words text-[3.6rem] sm:text-7xl lg:text-8xl">{organization.name}</h1>
              {lead && <p className="mt-5 max-w-2xl text-lg text-white/85 sm:text-xl">{lead}</p>}
              {mission && <p className="mt-3 max-w-2xl text-base text-white/70">{mission}</p>}
            </div>
          </div>
        </div>
      </header>

      <main>
        <CrestSection id="events" number="01" title={tournaments.length === 1 ? 'The event' : 'Events'}>
          {error && <p className="mb-6 border-l-2 border-[color:var(--crest-maroon)] pl-4 text-sm">{error}</p>}
          {tournaments.length === 0 ? (
            <p className="text-lg crest-muted">No tournaments are listed right now. Check back soon.</p>
          ) : (
            <ul className="m-0 list-none border-t-2 border-[color:var(--crest-maroon)] p-0">
              {tournaments.map((tournament) => {
                const date = crestDateParts(tournament.event_date);
                const status = getTournamentPublicStatus(tournament);
                const detailHref = withPreservedOrgParam(`/${tournament.slug}`, search);
                const registerHref = withPreservedOrgParam(`/${tournament.slug}/register`, search);
                const meta = [tournament.format_name, readableFee(tournament), tournament.location_name].filter(Boolean);
                const isWaitlist = Boolean((tournament.at_capacity || tournament.public_at_capacity) && tournament.waitlist_enabled);
                return (
                  <li
                    key={tournament.id}
                    className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-5 gap-y-4 border-b border-[color:var(--crest-line-strong)] py-7 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-center sm:gap-x-8"
                  >
                    <div className="text-[color:var(--crest-maroon)]" aria-hidden={date ? undefined : true}>
                      {date ? (
                        <>
                          <span className="crest-label block">{date.month}</span>
                          <span className="crest-num block text-5xl leading-none sm:text-6xl">{date.day}</span>
                          <span className="crest-num block text-sm crest-muted">{date.year}</span>
                        </>
                      ) : (
                        <span className="crest-label block">Date TBA</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="crest-label m-0 text-[color:var(--crest-maroon)]">{status.label}</p>
                      <h3 className="crest-heading mt-1.5 text-3xl text-[color:var(--crest-ink)] sm:text-4xl">
                        <Link to={detailHref} className="hover:underline hover:decoration-1 hover:underline-offset-4">
                          {tournament.name}
                        </Link>
                      </h3>
                      {meta.length > 0 && <p className="mt-2 text-base crest-muted">{meta.join(' · ')}</p>}
                    </div>
                    <div className="col-span-2 flex flex-col gap-3 sm:col-span-1 sm:items-end">
                      {tournament.can_register ? (
                        <CrestButton to={registerHref} variant="maroon">
                          {isWaitlist ? 'Join Waitlist' : 'Register'}
                        </CrestButton>
                      ) : null}
                      <Link
                        to={detailHref}
                        className={`crest-btn ${tournament.can_register ? 'crest-btn--ghost' : 'crest-btn--maroon'}`}
                        aria-label={`Event details: ${tournament.name}`}
                      >
                        <span>Event details</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CrestSection>

        {featuredSponsors && <PublicSponsors tournament={featuredSponsors} pack={pack} featuredOnly />}

        {hasContact && (
          <CrestSection id="contact" number="02" title="Get in touch" ground="paper-2">
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-lg sm:flex-row sm:flex-wrap sm:gap-x-10">
              {organization.contact_email && (
                <li>
                  <a href={`mailto:${organization.contact_email}`} className="crest-link">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    <span>{organization.contact_email}</span>
                  </a>
                </li>
              )}
              {organization.contact_phone && (
                <li>
                  <a href={`tel:${organization.contact_phone}`} className="crest-link">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <span>{organization.contact_phone}</span>
                  </a>
                </li>
              )}
              {website && (
                <li>
                  <a href={website} target="_blank" rel="noopener noreferrer" className="crest-link">
                    <span>{website.replace(/^https?:\/\//, '')}</span>
                  </a>
                </li>
              )}
            </ul>
          </CrestSection>
        )}
      </main>

      <CrestFooter
        orgName={organization.name}
        logoUrl={logoUrl}
        description={organization.description}
        homeTo={homeTo}
        links={nav}
      />
    </div>
  );
}
