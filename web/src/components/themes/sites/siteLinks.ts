import { withPreservedOrgParam } from '../../../utils/homepageConfig';
import type { SiteLinks } from './siteModel';

/** Every public address for one event. */
export function siteLinks(orgSlug: string, tournamentSlug: string, search: string): SiteLinks {
  const to = (path: string) => withPreservedOrgParam(path, search);
  return {
    hub: to('/'),
    event: to(`/${tournamentSlug}`),
    register: to(`/${tournamentSlug}/register`),
    sponsor: to(`/${orgSlug}/tournaments/${tournamentSlug}/sponsor`),
    donate: to(`/${orgSlug}/tournaments/${tournamentSlug}/donate`),
    raffle: to(`/${tournamentSlug}/raffle`),
    leaderboard: to(`/${tournamentSlug}/leaderboard`),
  };
}
