import type { LogoDisplay } from '../../../utils/homepageConfig';
import type { ThemePackId } from '../../../utils/themePacks';
import { resolvePublicImageUrl, type ResolvedTournamentBranding } from '../../../utils/branding';

/**
 * An event's own logo wins over the organization's, and the organization's reversed copy never stands in for it.
 * An organizer who picked the organization or reversed logo by name gets that one.
 */
export function brandingLogos(
  branding: Pick<ResolvedTournamentBranding, 'logoUrl' | 'organizationLogoUrl' | 'reversedLogoUrl' | 'eventEmblemUrl'>,
  choice: LogoDisplay = 'auto',
) {
  if (choice === 'org_logo' && branding.organizationLogoUrl) return { logoUrl: branding.organizationLogoUrl, reversedLogoUrl: null };
  // The reversed copy is light ink, so the two white-paper styles set the normal one of the same logo.
  if (choice === 'reversed_logo' && branding.reversedLogoUrl) return { logoUrl: branding.organizationLogoUrl, reversedLogoUrl: branding.reversedLogoUrl };
  const resolved = resolvePublicImageUrl(branding.logoUrl);
  if (resolved && resolved !== branding.organizationLogoUrl) return { logoUrl: resolved, reversedLogoUrl: null };
  // The event's second emblem stands in when it has no logo of its own.
  if (branding.eventEmblemUrl) return { logoUrl: branding.eventEmblemUrl, reversedLogoUrl: null };
  return { logoUrl: branding.organizationLogoUrl, reversedLogoUrl: branding.reversedLogoUrl };
}

/** Which logo the bar shows, and whether it needs a light plate to be read. */
export function siteLogo(packId: ThemePackId, logoUrl: string | null, reversedLogoUrl: string | null) {
  if (packId === 'default-clean' || packId === 'memorial-formal') return { url: logoUrl, plate: false };
  if (reversedLogoUrl) return { url: reversedLogoUrl, plate: false };
  // A crest is drawn to sit on the school's own colour.
  return { url: logoUrl, plate: packId !== 'crest-classic' };
}
