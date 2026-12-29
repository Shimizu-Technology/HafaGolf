import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useOrganization } from '../components/OrganizationProvider';
import { SignedInAdminBar } from '../components/SignedInAdminBar';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { SiteEventPage } from '../components/themes/sites/SiteEventPage';
import { siteLinks } from '../components/themes/sites/siteLinks';
import { api, Tournament } from '../services/api';
import { brandingLogos } from '../components/themes/sites/siteLogo';
import { resolvePublicImageUrl, useApplyBranding } from '../utils/branding';
import { resolveHomepageConfig, showsOrgBanner, withPreservedOrgParam } from '../utils/homepageConfig';
import { getDefaultOrgSlug } from '../utils/tenant';
import { getTournamentPublicStatus } from '../utils/tournamentStatus';

export function OrgTournamentPage() {
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const location = useLocation();
  const { organization, isLoading: orgLoading } = useOrganization();
  const orgSlug = organization?.slug || (!orgLoading ? getDefaultOrgSlug() : '');
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const branding = useApplyBranding(organization, tournament);
  const pack = branding.themePack;

  useEffect(() => {
    if (orgLoading) return;
    if (!orgSlug || !tournamentSlug) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchTournament() {
      setIsLoading(true);
      setError(null);
      try {
        const data = await api.getOrganizationTournament(orgSlug, tournamentSlug!);
        if (!cancelled) setTournament(data);
      } catch (err: unknown) {
        if (!cancelled) {
          console.error('Failed to fetch tournament:', err);
          setError(err instanceof Error ? err.message : 'Failed to load tournament');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchTournament();
    return () => {
      cancelled = true;
    };
  }, [orgLoading, orgSlug, tournamentSlug]);

  if (orgLoading || isLoading) {
    return <PublicMessage loading title="Loading tournament" />;
  }

  if (error || !tournament) {
    return (
      <PublicMessage title="Tournament Not Found" action={{ label: 'Back to tournaments', to: withPreservedOrgParam('/', location.search) }}>
        {error || 'The tournament does not exist.'}
      </PublicMessage>
    );
  }

  const homepageConfig = resolveHomepageConfig(
    organization?.homepage_config,
    tournament.homepage_config,
    tournament.theme_preset
  );
  const status = getTournamentPublicStatus(tournament);
  const links = siteLinks(orgSlug, tournament.slug, location.search);
  const showPhoto = homepageConfig.artwork_display !== 'none' &&
    Boolean(tournament.banner_url_override || showsOrgBanner(organization?.homepage_config, tournament.homepage_config));
  const logos = brandingLogos(branding);
  const showLockup = ['auto', 'commemorative_banner'].includes(homepageConfig.logo_display);
  const goesStraightToEvent = homepageConfig.landing_mode === 'direct_to_active_event';

  return (
    <>
      <SignedInAdminBar />
      <SiteEventPage
        tournament={tournament}
        organization={organization}
        pack={pack}
        status={status}
        logoUrl={branding.eventEmblemUrl || logos.logoUrl}
        reversedLogoUrl={branding.eventEmblemUrl && homepageConfig.logo_display !== 'reversed_logo' ? null : logos.reversedLogoUrl}
        photoUrl={showPhoto ? branding.eventPhotoUrl : null}
        lockupUrl={showLockup ? resolvePublicImageUrl(tournament.commemorative_banner_url) : null}
        links={goesStraightToEvent ? { ...links, hub: withPreservedOrgParam('/?view=hub', location.search) } : links}
        homepageConfig={homepageConfig}
      />
    </>
  );
}
