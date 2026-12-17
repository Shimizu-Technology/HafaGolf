import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft } from 'lucide-react';
import './fonts.css';
import './line.css';
import '../crest/skin.css';
import '../charity/skin.css';
import { lineInitials, type LineNavLink } from './lineContent';

export type { LineNavLink };

/**
 * Shared pieces for line-system public pages: emblem, top bar, page header,
 * section marker, buttons and footer. Everything is driven by organization and
 * tournament data plus the tenant brand variables; nothing here names a client.
 */

interface LineEmblemProps {
  logoUrl?: string | null;
  name?: string | null;
  size: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  decorative?: boolean;
}

const EMBLEM_SIZES: Record<LineEmblemProps['size'], string> = {
  sm: 'h-9 w-9',
  md: 'h-14 w-14',
  lg: 'h-28 w-28 sm:h-32 sm:w-32',
  xl: 'h-40 w-40 sm:h-56 sm:w-56 lg:h-64 lg:w-64',
};

/** The organization's emblem from Brand Kit data, or a ruled monogram when none is set. */
export function LineEmblem({ logoUrl, name, size, className = '', decorative = false }: LineEmblemProps) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={decorative ? '' : name ? `${name} logo` : 'Organization logo'}
        className={`line-emblem ${EMBLEM_SIZES[size]} shrink-0 object-contain ${className}`}
        width={size === 'xl' ? 256 : size === 'lg' ? 128 : size === 'md' ? 56 : 36}
        height={size === 'xl' ? 256 : size === 'lg' ? 128 : size === 'md' ? 56 : 36}
        decoding="async"
      />
    );
  }
  const initials = lineInitials(name);
  const textSize =
    size === 'xl' ? 'text-6xl sm:text-7xl' : size === 'lg' ? 'text-4xl' : size === 'md' ? 'text-xl' : 'text-sm';
  return (
    <span
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name ? `${name} monogram` : undefined}
      className={`${EMBLEM_SIZES[size]} line-display inline-flex shrink-0 items-center justify-center line-emblem-frame border border-[color:var(--line-accent)] p-1 text-[color:var(--line-accent)] ${className}`}
    >
      <span className={`flex h-full w-full items-center justify-center line-emblem-frame border border-[color:var(--line-accent-soft)] ${textSize}`}>
        {initials}
      </span>
    </span>
  );
}

interface LineTopBarProps {
  orgName: string;
  logoUrl?: string | null;
  homeTo: string;
  links?: LineNavLink[];
}

/** Thin bar inside the brand opening: emblem + name home link, page links on wider screens. */
export function LineTopBar({ orgName, logoUrl, homeTo, links = [] }: LineTopBarProps) {
  return (
    <div className="line-topbar flex min-h-[64px] items-center justify-between gap-4 border-b border-[color:var(--line-accent-soft)] py-2">
      <Link to={homeTo} className="flex min-h-[44px] items-center gap-3 text-white">
        <LineEmblem logoUrl={logoUrl} name={orgName} size="sm" className={logoUrl ? "line-brand-emblem" : undefined} decorative />
        <span className="line-brand-name line-heading text-lg uppercase tracking-[0.06em]">{orgName}</span>
      </Link>
      {links.length > 0 && (
        <nav aria-label="Event pages" className="hidden items-center gap-7 sm:flex">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="line-label inline-flex min-h-[44px] items-center text-white/80 transition-colors duration-200 hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

interface LinePageHeaderProps {
  orgName: string;
  logoUrl?: string | null;
  homeTo: string;
  links?: LineNavLink[];
  backTo?: string;
  backLabel?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}

/** Compact brand header used on sponsor, donate and registration screens. */
export function LinePageHeader({
  orgName,
  logoUrl,
  homeTo,
  links,
  backTo,
  backLabel,
  eyebrow,
  title,
  subtitle,
  children,
}: LinePageHeaderProps) {
  return (
    <header className="bg-[color:var(--line-brand)] text-white" data-hero-variant="crest">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <LineTopBar orgName={orgName} logoUrl={logoUrl} homeTo={homeTo} links={links} />
        <div className="pb-10 pt-6 sm:pb-14 sm:pt-10">
          {backTo && (
            <Link
              to={backTo}
              className="-ml-1 inline-flex min-h-[44px] items-center gap-1 text-sm text-white/75 transition-colors duration-200 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {backLabel}
            </Link>
          )}
          {eyebrow && <p className="line-label mt-3 text-[color:var(--line-accent)]">{eyebrow}</p>}
          <h1 className="line-display mt-3 max-w-4xl break-words text-[2.75rem] sm:text-6xl lg:text-7xl">{title}</h1>
          {subtitle && <p className="mt-4 max-w-2xl text-base text-white/80 sm:text-lg">{subtitle}</p>}
          {children}
        </div>
      </div>
    </header>
  );
}

interface LineSectionProps {
  id?: string;
  number: string;
  title: string;
  ground?: 'paper' | 'paper-2' | 'deep';
  children: ReactNode;
  aside?: ReactNode;
}

/** Hole-numbered section: the number sits in a left gutter on desktop, above the heading on phones. */
export function LineSection({ id, number, title, ground = 'paper', children, aside }: LineSectionProps) {
  const groundClass =
    ground === 'deep'
      ? 'bg-[color:var(--line-deep)] text-white'
      : ground === 'paper-2'
      ? 'bg-[color:var(--line-paper-alt)] line-on-paper'
      : 'line-on-paper';
  const numberClass = ground === 'deep' ? 'text-[color:var(--line-accent)]' : 'text-[color:var(--line-brand)]';
  const ruleClass = ground === 'deep' ? 'border-[color:var(--line-accent-soft)]' : 'border-[color:var(--line-rule-strong)]';
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={groundClass}>
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="grid gap-3 lg:grid-cols-[7rem_minmax(0,1fr)] lg:gap-10">
          <div className={`line-section-rule pt-3 ${ruleClass}`} aria-hidden="true">
            <span className={`line-section-marker line-num text-2xl lg:text-4xl ${numberClass}`}>{number}</span>
          </div>
          <div className={`line-section-rule-divider min-w-0 lg:pt-3 ${ruleClass}`}>
            <div className={aside ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]' : ''}>
              <div className="min-w-0">
                <h2
                  id={id ? `${id}-title` : undefined}
                  className={`line-heading text-4xl sm:text-5xl ${ground === 'deep' ? 'text-white' : 'text-[color:var(--line-brand)]'}`}
                >
                  {title}
                </h2>
                <div className="mt-6">{children}</div>
              </div>
              {aside && <div className="min-w-0">{aside}</div>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface LineButtonProps {
  to: string;
  variant: 'accent' | 'brand' | 'ghost' | 'ghost-light';
  children: ReactNode;
  className?: string;
  arrow?: boolean;
}

export function LineButton({ to, variant, children, className = '', arrow = true }: LineButtonProps) {
  return (
    <Link to={to} className={`line-btn line-btn--${variant} ${className}`}>
      <span>{children}</span>
      {arrow && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
    </Link>
  );
}

export function LineTextLink({ to, children, className = '' }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={`line-link ${className}`}>
      <span>{children}</span>
      <ArrowRight className="line-link__arrow h-4 w-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}

interface LineFooterProps {
  orgName: string;
  logoUrl?: string | null;
  /** Accepted for API symmetry; the footer stays light and does not repeat it. */
  description?: string | null;
  homeTo: string;
  links?: LineNavLink[];
}

export function LineFooter({ orgName, logoUrl, homeTo, links = [] }: LineFooterProps) {
  return (
    <footer className="bg-[color:var(--line-deepest)] text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-8">
        <div className="flex items-center gap-4">
          <LineEmblem logoUrl={logoUrl} name={orgName} size="md" className={logoUrl ? "line-brand-emblem" : undefined} decorative />
          <div className="line-footer-brand-name">
            <Link to={homeTo} className="line-heading inline-flex min-h-[44px] items-center text-xl uppercase tracking-[0.06em]">
              {orgName}
            </Link>
          </div>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-start gap-x-6 sm:justify-end">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="line-label inline-flex min-h-[44px] items-center text-white/75 transition-colors duration-200 hover:text-white"
            >
              {link.label}
            </Link>
          ))}
          <Link
            to="/admin"
            className="line-label inline-flex min-h-[44px] items-center text-white/70 transition-colors duration-200 hover:text-white"
          >
            Admin
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function LineOpeningArtwork({ logoUrl, orgName, photoUrl, photoAlt, showBadge = true, photoFirst = true, isPhotograph = false }: {
  logoUrl: string | null;
  orgName: string;
  photoUrl: string | null;
  photoAlt: string;
  showBadge?: boolean;
  photoFirst?: boolean;
  isPhotograph?: boolean;
}) {
  return (
  <div className={photoFirst ? "order-first lg:order-none" : undefined} data-photo-slot="event-photo">
    {photoUrl ? (
      <div className={`line-artwork relative overflow-hidden border border-[color:var(--line-accent-soft)]${isPhotograph ? ' line-artwork-photo' : ''}`}>
        <img src={photoUrl} alt={photoAlt} className="aspect-[4/3] w-full object-cover" />
        {showBadge && (
          <span className="absolute bottom-3 left-3 bg-[color:var(--line-brand)] p-1.5">
            <LineEmblem logoUrl={logoUrl} name={orgName} size="md" decorative />
          </span>
        )}
      </div>
    ) : (
      <div className="flex items-center lg:justify-center line-emblem-frame lg:border lg:border-[color:var(--line-accent-soft)] lg:p-2">
        <div className="lg:flex lg:aspect-square lg:w-full lg:items-center lg:justify-center line-emblem-frame lg:border lg:border-[color:var(--line-accent-soft)]">
          <LineEmblem logoUrl={logoUrl} name={orgName} size="xl" className="!h-28 !w-28 sm:!h-36 sm:!w-36 lg:!h-64 lg:!w-64" />
        </div>
      </div>
    )}
  </div>
  );
}
