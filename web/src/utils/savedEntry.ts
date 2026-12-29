/**
 * Remembers one saved, unpaid entry for each event, so a reload can find it again.
 * Kept for this tab only: a shared phone or clubhouse tablet must not open someone else's entry later.
 */
const keyFor = (orgSlug: string, tournamentSlug: string) => `hafagolf:entry:${orgSlug}:${tournamentSlug}`;

export function rememberEntry(orgSlug: string, tournamentSlug: string, paymentToken: string) {
  try {
    sessionStorage.setItem(keyFor(orgSlug, tournamentSlug), paymentToken);
  } catch {
    // Storage is blocked. The page still works; a reload just can't find the entry.
  }
}

export function rememberedEntry(orgSlug: string, tournamentSlug: string): string | null {
  try {
    return sessionStorage.getItem(keyFor(orgSlug, tournamentSlug));
  } catch {
    return null;
  }
}

export function forgetEntry(orgSlug: string, tournamentSlug: string) {
  try {
    sessionStorage.removeItem(keyFor(orgSlug, tournamentSlug));
  } catch {
    // Nothing was kept.
  }
}
