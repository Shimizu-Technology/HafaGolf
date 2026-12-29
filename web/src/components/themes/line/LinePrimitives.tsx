import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft } from 'lucide-react';
import './fonts.css';
import './line.css';
import type { LineNavLink } from './lineContent';
import type { SiteContact } from '../sites/siteModel';
import { SiteBar, SiteFooter } from '../sites/SiteChrome';
import '../sites/siteFonts.css';
import '../sites/site.css';

export type { LineNavLink };

/**
 * Shared pieces for the working pages (register, sponsor, donate, raffle,
 * leaderboard): page header, buttons and footer. Everything is driven by organization and
 * tournament data plus the tenant brand variables; nothing here names a client.
 */

interface LineTopBarProps {
  orgName: string;
  logoUrl?: string | null;
  logoOnPlate?: boolean;
  homeTo: string;
  links?: LineNavLink[];
}

/** Logo (or name) home link, with page links on wider screens. */
export function LineTopBar({ orgName, logoUrl, logoOnPlate, homeTo, links = [] }: LineTopBarProps) {
  return <SiteBar orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} links={links} />;
}

interface LinePageHeaderProps extends LineTopBarProps {
  backTo?: string;
  backLabel?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}

/** Short opening for the register, sponsor, donate, raffle and leaderboard pages. */
export function LinePageHeader({ orgName, logoUrl, logoOnPlate, homeTo, links, backTo, backLabel, eyebrow, title, subtitle, children }: LinePageHeaderProps) {
  return (
    <header className="line-page-header" data-hero-variant="page">
      <div className="line-page-art" aria-hidden="true" />
      <div className="st-in">
        <LineTopBar orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} links={links} />
        <div className="line-page-title">
          {backTo && (
            <Link to={backTo} className="line-page-back">
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              {backLabel}
            </Link>
          )}
          <h1 className="line-display">{title}</h1>
          {eyebrow && <p className="line-page-eyebrow">{eyebrow}</p>}
          {subtitle && <p className="line-page-subtitle">{subtitle}</p>}
          {children}
        </div>
      </div>
    </header>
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

interface LineFooterProps extends LineTopBarProps {
  contact?: SiteContact | null;
}

export function LineFooter({ orgName, logoUrl, logoOnPlate, homeTo, links = [], contact }: LineFooterProps) {
  return <SiteFooter orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} links={links} contact={contact} />;
}
