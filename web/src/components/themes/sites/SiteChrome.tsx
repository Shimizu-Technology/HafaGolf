import { Link } from 'react-router-dom';
import { safeExternalUrl } from '../../../utils/publicLinks';
import type { SiteAction } from './siteModel';

export function SiteBar({ orgName, logoUrl, logoOnPlate = false, homeTo, links = [] }: {
  orgName: string;
  logoUrl?: string | null;
  /** Put a dark-ink logo on a light plate when the bar sits on a dark ground. */
  logoOnPlate?: boolean;
  homeTo: string;
  links?: SiteAction[];
}) {
  return (
    <div className="st-bar">
      <Link to={homeTo} className="st-bar-home" aria-label={`${orgName} home`}>
        {logoUrl ? (
          <>
            <img src={logoUrl} alt={orgName} data-plate={logoOnPlate || undefined} decoding="async" />
            {/* A crest needs its name beside it. A wordmark already says it. */}
            <span className="st-bar-name" aria-hidden="true">{orgName}</span>
          </>
        ) : (
          <span>{orgName}</span>
        )}
      </Link>
      {links.length > 0 && (
        <nav aria-label="Event pages">
          {links.map((link) => <Link key={link.to} to={link.to}>{link.label}</Link>)}
        </nav>
      )}
    </div>
  );
}

export function SiteFooter({ orgName, logoUrl, logoOnPlate = false, homeTo, links, contact }: {
  orgName: string;
  logoUrl?: string | null;
  logoOnPlate?: boolean;
  homeTo: string;
  links: SiteAction[];
  contact?: { name?: string | null; phone?: string | null; email?: string | null; website?: string | null } | null;
}) {
  const link = safeExternalUrl(contact?.website);
  // No point sending someone to the page they are on.
  const website = link && new URL(link).host !== window.location.host ? link : null;
  const hasContact = Boolean(contact?.name || contact?.phone || contact?.email || website);
  return (
    <footer className="st-footer">
      <div className="st-in">
        <div className="st-footer-org">
          {logoUrl && <img src={logoUrl} alt="" data-plate={logoOnPlate || undefined} loading="lazy" />}
          <Link to={homeTo}>{orgName}</Link>
        </div>
        {hasContact && (
          <address>
            {contact?.name && <span>{contact.name}</span>}
            {contact?.phone && <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>{contact.phone}</a>}
            {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
            {website && <a href={website} target="_blank" rel="noopener noreferrer">{website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
          </address>
        )}
        <nav aria-label="Footer">
          {links.map((link) => <Link key={link.to} to={link.to}>{link.label}</Link>)}
          <Link to="/admin">Organizer sign in</Link>
        </nav>
      </div>
    </footer>
  );
}
