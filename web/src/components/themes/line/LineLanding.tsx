import { Mail, Phone } from 'lucide-react';
import { PublicSponsors } from '../../PublicSponsors';
import type { Tournament } from '../../../services/api';
import type { ThemePackDefinition } from '../../../utils/themePacks';
import { withPreservedOrgParam } from '../../../utils/homepageConfig';
import { LineEmblem, LineFooter, LineSection, LineTopBar, type LineNavLink } from './LinePrimitives';
import { LineSponsorList } from './LineSponsorList';
import { LineEventList } from './LineEventList';

interface LineLandingOrg {
  name: string;
  slug: string;
  description?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website_url?: string | null;
  primary_host?: string | null;
  settings?: { homepage_tagline?: string | null; homepage_mission?: string | null } | null;
}

interface LineLandingProps {
  organization: LineLandingOrg;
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

/** Organization opening, upcoming and past events, and contact links. */
export function LineLanding({ organization, tournaments, pack, logoUrl, bannerUrl, search, error, featuredSponsors }: LineLandingProps) {
  const missionOpening = pack.line?.opening === 'mission';
  const featured = tournaments.find((t) => t.status === 'open' || t.status === 'in_progress') || tournaments[0];
  const lead = organization.settings?.homepage_tagline || organization.description || null;
  const mission = organization.settings?.homepage_mission || null;
  const homeTo = withPreservedOrgParam('/', search);
  const nav: LineNavLink[] = featured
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
  const showLineSponsors = missionOpening && featuredSponsors?.show_public_sponsors !== false && Boolean(featuredSponsors?.sponsors?.length);
  const hasContact = Boolean(organization.contact_email || organization.contact_phone || website);

  return (
    <div data-line-skin={pack.line?.skin} className="line-root min-h-screen" data-theme-pack={pack.id} data-line-page="home">
      <header
        className="relative bg-[color:var(--line-brand)] text-white"
        data-hero-variant={missionOpening ? "line" : "crest"}
        data-photo-slot="org-banner"
      >
        {bannerUrl && !missionOpening && (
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
          <LineTopBar orgName={organization.name} logoUrl={logoUrl} homeTo={homeTo} links={nav} />
          <div className={`grid gap-8 pb-14 pt-10 sm:pb-20 sm:pt-16 lg:items-center lg:gap-14 ${missionOpening ? 'lg:grid-cols-2' : 'lg:grid-cols-[auto_minmax(0,1fr)]'}`}>
            {!missionOpening && <LineEmblem logoUrl={logoUrl} name={organization.name} size="xl" className="!h-32 !w-32 sm:!h-44 sm:!w-44 lg:!h-56 lg:!w-56" />}
            <div className="min-w-0">
              {missionOpening && lead && <p className="line-label mb-4 text-[color:var(--line-accent)]">{lead}</p>}
              <h1 className="line-display break-words text-[3.6rem] sm:text-7xl lg:text-8xl">{organization.name}</h1>
              {!missionOpening && lead && <p className="mt-5 max-w-2xl text-lg text-white/85 sm:text-xl">{lead}</p>}
              {mission && <p className="mt-3 max-w-2xl text-base text-[color:var(--line-on-brand-detail)]">{mission}</p>}
            </div>
            {missionOpening && bannerUrl && (
              <figure className="line-artwork line-artwork-photo m-0 border-b-4 border-[color:var(--line-accent)]">
                <img src={bannerUrl} alt="" className="aspect-[4/3] w-full object-cover" />
              </figure>
            )}
          </div>
        </div>
      </header>

      <main>
        <LineSection id="events" number="01" title={tournaments.length === 1 ? 'The event' : 'Events'}>
          {error && <p className="mb-6 border-l-2 border-[color:var(--line-brand)] pl-4 text-sm">{error}</p>}
          <LineEventList tournaments={tournaments} search={search} />
        </LineSection>

        {featuredSponsors && (missionOpening
          ? showLineSponsors && <LineSponsorList tournament={featuredSponsors} number="02" featured />
          : <PublicSponsors tournament={featuredSponsors} pack={pack} featuredOnly />)}

        {hasContact && (
          <LineSection id="contact" number={showLineSponsors ? "03" : "02"} title="Get in touch" ground="paper-2">
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-lg sm:flex-row sm:flex-wrap sm:gap-x-10">
              {organization.contact_email && (
                <li>
                  <a href={`mailto:${organization.contact_email}`} className="line-link">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    <span>{organization.contact_email}</span>
                  </a>
                </li>
              )}
              {organization.contact_phone && (
                <li>
                  <a href={`tel:${organization.contact_phone}`} className="line-link">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <span>{organization.contact_phone}</span>
                  </a>
                </li>
              )}
              {website && (
                <li>
                  <a href={website} target="_blank" rel="noopener noreferrer" className="line-link">
                    <span>{website.replace(/^https?:\/\//, '')}</span>
                  </a>
                </li>
              )}
            </ul>
          </LineSection>
        )}
      </main>

      <LineFooter
        orgName={organization.name}
        logoUrl={logoUrl}
        description={organization.description}
        homeTo={homeTo}
        links={nav}
      />
    </div>
  );
}
