import type { ThemePackId } from '../../../utils/themePacks';
import { resolvePublicImageUrl, type ResolvedTournamentBranding } from '../../../utils/branding';

/** An event's own logo wins over the organization's, and the organization's reversed copy never stands in for it. */
export function brandingLogos(branding: Pick<ResolvedTournamentBranding, 'logoUrl' | 'organizationLogoUrl' | 'reversedLogoUrl'>) {
  const resolved = resolvePublicImageUrl(branding.logoUrl);
  const eventOwn = Boolean(resolved && resolved !== branding.organizationLogoUrl);
  return { logoUrl: resolved || branding.organizationLogoUrl, reversedLogoUrl: eventOwn ? null : branding.reversedLogoUrl };
}

/** Which logo the bar shows, and whether it needs a light plate to be read. */
export function siteLogo(packId: ThemePackId, logoUrl: string | null, reversedLogoUrl: string | null) {
  if (packId === 'default-clean' || packId === 'memorial-formal') return { url: logoUrl, plate: false };
  if (reversedLogoUrl) return { url: reversedLogoUrl, plate: false };
  // A crest is drawn to sit on the school's own colour.
  return { url: logoUrl, plate: packId !== 'crest-classic' };
}
