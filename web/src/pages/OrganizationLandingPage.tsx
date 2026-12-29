import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useOrganization } from '../components/OrganizationProvider';
import { SignedInAdminBar } from '../components/SignedInAdminBar';
import { api, Tournament } from '../services/api';
import { SiteHome } from '../components/themes/sites/SiteEventPage';
import { siteLinks } from '../components/themes/sites/siteLinks';
import type { SiteLinks } from '../components/themes/sites/siteModel';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { resolvePublicImageUrl, useApplyBranding } from '../utils/branding';
import { getDefaultOrgSlug } from '../utils/tenant';
import {
  resolveHomepageConfig,
  showsOrgBanner,
  withPreservedOrgParam,
} from '../utils/homepageConfig';

export function OrganizationLandingPage() {
  const { organization, isLoading: orgLoading } = useOrganization();
  const navigate = useNavigate();
  const location = useLocation();
  const orgSlug = organization?.slug || (!orgLoading ? getDefaultOrgSlug() : '');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [featuredSponsors, setFeaturedSponsors] = useState<Tournament | null>(null);
  const activeTournament = tournaments.find((t) => t.status === 'open' || t.status === 'in_progress');
  const featuredTournament = activeTournament || tournaments[0];
  const featuredThemePreset = featuredTournament?.theme_preset;
  const sponsorEventSlug =
    organization?.show_homepage_sponsors && featuredTournament?.show_public_sponsors !== false
      ? featuredTournament?.slug
      : null;

  const homepageConfig = useMemo(
    () => resolveHomepageConfig(organization?.homepage_config, featuredTournament?.homepage_config, featuredThemePreset),
    [organization?.homepage_config, featuredTournament?.homepage_config, featuredThemePreset]
  );

  const forceHubView = useMemo(
    () => new URLSearchParams(location.search).get('view') === 'hub',
    [location.search]
  );

  const shouldRedirectToActive = Boolean(
    !forceHubView && homepageConfig.landing_mode === 'direct_to_active_event' && activeTournament?.slug
  );

  useEffect(() => {
    if (orgLoading || isLoading || !shouldRedirectToActive || !activeTournament?.slug) return;
    navigate(withPreservedOrgParam(`/${activeTournament.slug}`, location.search), { replace: true });
  }, [orgLoading, isLoading, shouldRedirectToActive, activeTournament?.slug, location.search, navigate]);

  useEffect(() => {
    if (!orgSlug || !sponsorEventSlug) return;
    let cancelled = false;

    api
      .getOrganizationTournament(orgSlug, sponsorEventSlug)
      .then((event) => {
        if (!cancelled) setFeaturedSponsors(event);
      })
      .catch(() => {
        if (!cancelled) setFeaturedSponsors(null);
      });

    return () => {
      cancelled = true;
    };
  }, [orgSlug, sponsorEventSlug]);

  const featuredTournamentBranding = useMemo(
    () => (featuredThemePreset ? { theme_preset: featuredThemePreset, use_org_branding: true } : null),
    [featuredThemePreset]
  );

  const branding = useApplyBranding(organization, featuredTournamentBranding);
  const pack = branding.themePack;

  useEffect(() => {
    document.title = organization?.name ? `${organization.name} — Events` : 'HafaGolf — Events';
  }, [organization?.name]);

  useEffect(() => {
    if (orgLoading) return;
    if (!orgSlug) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchTournaments() {
      setIsLoading(true);
      setError(null);
      try {
        const data = await api.getOrganizationTournaments(orgSlug);
        if (!cancelled) setTournaments(data);
      } catch (err: unknown) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : 'Failed to load tournaments';
          console.error('Failed to fetch tournaments:', err);
          setError(message);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    fetchTournaments();
    return () => {
      cancelled = true;
    };
  }, [orgLoading, orgSlug]);

  if (orgLoading || isLoading || shouldRedirectToActive) {
    return <PublicMessage loading title="Loading" />;
  }

  if (!organization) {
    return (
      <PublicMessage title="Organization Not Found">
        This organization does not exist or may have been removed.
      </PublicMessage>
    );
  }

  const homepageSponsors = sponsorEventSlug &&
    featuredSponsors?.slug === sponsorEventSlug &&
    featuredSponsors.organization_slug === orgSlug
    ? featuredSponsors
    : null;

  const linksFor = (tournament: Tournament): SiteLinks => siteLinks(orgSlug, tournament.slug, location.search);

  return (
    <>
      <SignedInAdminBar dashboardPath="/admin" />
      <SiteHome
        organization={organization}
        tournaments={tournaments}
        pack={pack}
        logoUrl={homepageConfig.logo_display === 'none' ? null : branding.organizationLogoUrl}
        reversedLogoUrl={homepageConfig.logo_display === 'none' ? null : branding.reversedLogoUrl}
        bannerUrl={showsOrgBanner(organization.homepage_config) ? resolvePublicImageUrl(branding.bannerUrl) : null}
        plain={homepageConfig.artwork_display === 'none'}
        search={location.search}
        error={error}
        featuredSponsors={homepageSponsors}
        linksFor={linksFor}
      />
    </>
  );
}
