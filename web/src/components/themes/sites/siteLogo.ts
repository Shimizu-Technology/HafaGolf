import type { ThemePackId } from '../../../utils/themePacks';

/** Which logo the bar shows, and whether it needs a light plate to be read. */
export function siteLogo(packId: ThemePackId, logoUrl: string | null, reversedLogoUrl: string | null) {
  if (packId === 'default-clean' || packId === 'memorial-formal') return { url: logoUrl, plate: false };
  if (reversedLogoUrl) return { url: reversedLogoUrl, plate: false };
  // A crest is drawn to sit on the school's own colour.
  return { url: logoUrl, plate: packId !== 'crest-classic' };
}
