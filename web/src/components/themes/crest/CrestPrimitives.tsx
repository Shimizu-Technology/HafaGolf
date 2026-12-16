import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft } from 'lucide-react';
import './crest.css';
import { crestInitials, type CrestNavLink } from './crestContent';

export type { CrestNavLink };

/**
 * Shared pieces for crest-classic public pages: emblem, top bar, page header,
 * section marker, buttons and footer. Everything is driven by organization and
 * tournament data plus the tenant brand variables; nothing here names a client.
 */

interface CrestEmblemProps {
  logoUrl?: string | null;
  name?: string | null;
  size: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  decorative?: boolean;
}

const EMBLEM_SIZES: Record<CrestEmblemProps['size'], string> = {
  sm: 'h-9 w-9',
  md: 'h-14 w-14',
  lg: 'h-28 w-28 sm:h-32 sm:w-32',
  xl: 'h-40 w-40 sm:h-56 sm:w-56 lg:h-64 lg:w-64',
};

/** The organization's crest from Brand Kit data, or a ruled monogram when none is set. */
export function CrestEmblem({ logoUrl, name, size, className = '', decorative = false }: CrestEmblemProps) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={decorative ? '' : name ? `${name} crest` : 'Crest'}
        className={`${EMBLEM_SIZES[size]} shrink-0 object-contain ${className}`}
        width={size === 'xl' ? 256 : size === 'lg' ? 128 : size === 'md' ? 56 : 36}
        height={size === 'xl' ? 256 : size === 'lg' ? 128 : size === 'md' ? 56 : 36}
        decoding="async"
      />
    );
  }
  const initials = crestInitials(name);
  const textSize =
    size === 'xl' ? 'text-6xl sm:text-7xl' : size === 'lg' ? 'text-4xl' : size === 'md' ? 'text-xl' : 'text-sm';
  return (
    <span
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name ? `${name} monogram` : undefined}
      className={`${EMBLEM_SIZES[size]} crest-display inline-flex shrink-0 items-center justify-center border border-[color:var(--crest-gold)] p-1 text-[color:var(--crest-gold)] ${className}`}
    >
      <span className={`flex h-full w-full items-center justify-center border border-[color:var(--crest-gold-soft)] ${textSize}`}>
        {initials}
      </span>
    </span>
  );
}

interface CrestTopBarProps {
  orgName: string;
  logoUrl?: string | null;
  homeTo: string;
  links?: CrestNavLink[];
}

/** Thin bar inside the maroon opening: crest + name home link, page links on wider screens. */
export function CrestTopBar({ orgName, logoUrl, homeTo, links = [] }: CrestTopBarProps) {
  return (
    <div className="flex min-h-[64px] items-center justify-between gap-4 border-b border-[color:var(--crest-gold-soft)] py-2">
      <Link to={homeTo} className="flex min-h-[44px] items-center gap-3 text-white">
        <CrestEmblem logoUrl={logoUrl} name={orgName} size="sm" decorative />
        <span className="crest-heading text-lg uppercase tracking-[0.06em]">{orgName}</span>
      </Link>
      {links.length > 0 && (
        <nav aria-label="Event pages" className="hidden items-center gap-7 sm:flex">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="crest-label inline-flex min-h-[44px] items-center text-white/80 transition-colors duration-200 hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

interface CrestPageHeaderProps {
  orgName: string;
  logoUrl?: string | null;
  homeTo: string;
  links?: CrestNavLink[];
  backTo?: string;
  backLabel?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}

/** Compact maroon header used on sponsor, donate and registration screens. */
export function CrestPageHeader({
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
}: CrestPageHeaderProps) {
  return (
    <header className="bg-[color:var(--crest-maroon)] text-white" data-hero-variant="crest">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <CrestTopBar orgName={orgName} logoUrl={logoUrl} homeTo={homeTo} links={links} />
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
          {eyebrow && <p className="crest-label mt-3 text-[color:var(--crest-gold)]">{eyebrow}</p>}
          <h1 className="crest-display mt-3 max-w-4xl break-words text-[2.75rem] sm:text-6xl lg:text-7xl">{title}</h1>
          {subtitle && <p className="mt-4 max-w-2xl text-base text-white/80 sm:text-lg">{subtitle}</p>}
          {children}
        </div>
      </div>
    </header>
  );
}

interface CrestSectionProps {
  id?: string;
  number: string;
  title: string;
  ground?: 'paper' | 'paper-2' | 'deep';
  children: ReactNode;
  aside?: ReactNode;
}

/** Hole-numbered section: the number sits in a left gutter on desktop, above the heading on phones. */
export function CrestSection({ id, number, title, ground = 'paper', children, aside }: CrestSectionProps) {
  const groundClass =
    ground === 'deep'
      ? 'bg-[color:var(--crest-deep)] text-white'
      : ground === 'paper-2'
      ? 'bg-[color:var(--crest-paper-2)] crest-on-paper'
      : 'crest-on-paper';
  const numberClass = ground === 'deep' ? 'text-[color:var(--crest-gold)]' : 'text-[color:var(--crest-maroon)]';
  const ruleClass = ground === 'deep' ? 'border-[color:var(--crest-gold-soft)]' : 'border-[color:var(--crest-line-strong)]';
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={groundClass}>
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="grid gap-3 lg:grid-cols-[7rem_minmax(0,1fr)] lg:gap-10">
          <div className={`border-t pt-3 ${ruleClass}`} aria-hidden="true">
            <span className={`crest-num text-2xl lg:text-4xl ${numberClass}`}>{number}</span>
          </div>
          <div className={`min-w-0 lg:border-t lg:pt-3 ${ruleClass}`}>
            <div className={aside ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]' : ''}>
              <div className="min-w-0">
                <h2
                  id={id ? `${id}-title` : undefined}
                  className={`crest-heading text-4xl sm:text-5xl ${ground === 'deep' ? 'text-white' : 'text-[color:var(--crest-maroon)]'}`}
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

interface CrestButtonProps {
  to: string;
  variant: 'gold' | 'maroon' | 'ghost' | 'ghost-light';
  children: ReactNode;
  className?: string;
  arrow?: boolean;
}

export function CrestButton({ to, variant, children, className = '', arrow = true }: CrestButtonProps) {
  return (
    <Link to={to} className={`crest-btn crest-btn--${variant} ${className}`}>
      <span>{children}</span>
      {arrow && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
    </Link>
  );
}

export function CrestTextLink({ to, children, className = '' }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={`crest-link ${className}`}>
      <span>{children}</span>
      <ArrowRight className="crest-link__arrow h-4 w-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}

interface CrestFooterProps {
  orgName: string;
  logoUrl?: string | null;
  /** Accepted for API symmetry; the footer stays light and does not repeat it. */
  description?: string | null;
  homeTo: string;
  links?: CrestNavLink[];
}

export function CrestFooter({ orgName, logoUrl, homeTo, links = [] }: CrestFooterProps) {
  return (
    <footer className="bg-[color:var(--crest-deepest)] text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-8">
        <div className="flex items-center gap-4">
          <CrestEmblem logoUrl={logoUrl} name={orgName} size="md" decorative />
          <div>
            <Link to={homeTo} className="crest-heading inline-flex min-h-[44px] items-center text-xl uppercase tracking-[0.06em]">
              {orgName}
            </Link>
          </div>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-start gap-x-6 sm:justify-end">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="crest-label inline-flex min-h-[44px] items-center text-white/75 transition-colors duration-200 hover:text-white"
            >
              {link.label}
            </Link>
          ))}
          <Link
            to="/admin"
            className="crest-label inline-flex min-h-[44px] items-center text-white/45 transition-colors duration-200 hover:text-white/80"
          >
            Admin
          </Link>
        </nav>
      </div>
    </footer>
  );
}
