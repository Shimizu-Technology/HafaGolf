import type { Tournament } from '../../../services/api';
import { resolvePublicImageUrl } from '../../../utils/branding';
import { safeExternalUrl } from '../../../utils/publicLinks';
import { LineSection } from './LinePrimitives';

const tierOrder = ['title', 'platinum', 'gold', 'silver', 'bronze', 'hole'];

export function LineSponsorList({ tournament, number, featured = false }: {
  tournament: Tournament;
  number: string;
  featured?: boolean;
}) {
  if (tournament.show_public_sponsors === false || !tournament.sponsors?.length) return null;

  const tiers = new Map(tournament.sponsor_tiers?.map((tier) => [tier.key, tier]));
  const rank = (key: string) => tiers.get(key)?.sort_order
    ?? (tierOrder.includes(key) ? tierOrder.indexOf(key) : tierOrder.length);
  const ordered = [...tournament.sponsors].sort((a, b) => rank(a.tier) - rank(b.tier));
  const sponsors = featured ? ordered.slice(0, 3) : ordered;

  return (
    <LineSection id="partners" number={number} title={tournament.sponsor_wall_title?.trim() || 'Our sponsors'} ground="paper-2">
      <ul className="m-0 list-none divide-y divide-[color:var(--line-rule)] border-y border-[color:var(--line-rule)] p-0">
        {sponsors.map((sponsor) => {
          const logo = resolvePublicImageUrl(sponsor.logo_url);
          const website = safeExternalUrl(sponsor.website_url);
          const tier = sponsor.tier_display || tiers.get(sponsor.tier)?.label || sponsor.tier;
          const course = tournament.course_configs?.find((item) => item.key === sponsor.course_key);
          return (
            <li key={sponsor.id} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] sm:items-center">
              <div className="flex min-w-0 items-center gap-4">
                {logo && <img src={logo} alt="" loading="lazy" className="h-10 w-16 shrink-0 object-contain" />}
                {website ? (
                  <a className="line-link break-words" href={website} target="_blank" rel="noopener noreferrer">{sponsor.name}</a>
                ) : <span className="break-words font-semibold">{sponsor.name}</span>}
              </div>
              <p className="line-label line-muted">
                {tier}{sponsor.hole_number != null && ` · ${course?.name ? `${course.name}, ` : ''}Hole ${sponsor.hole_number}`}
              </p>
            </li>
          );
        })}
      </ul>
    </LineSection>
  );
}
