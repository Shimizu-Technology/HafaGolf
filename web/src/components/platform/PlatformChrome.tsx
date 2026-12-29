import { ArrowUpRight, Flag } from 'lucide-react';
import { PLATFORM_CONTACT_EMAIL } from './platformContact';
import '../themes/sites/siteFonts.css';
import './platform.css';

function PlatformMark({ href }: { href: string }) {
  return (
    <a href={href} className="ph-mark">
      <Flag aria-hidden="true" size={20} />
      HafaGolf
    </a>
  );
}

export function PlatformHeader({
  consoleHref,
  home = false,
  directory = false,
  onContact = false,
}: {
  consoleHref: string;
  home?: boolean;
  directory?: boolean;
  onContact?: boolean;
}) {
  return (
    <header className="ph-header">
      <a className="ph-skip" href="#platform-content">Skip to content</a>
      <div className="ph-wrap ph-header-inner">
        <PlatformMark href={home ? '#top' : '/'} />
        <nav aria-label="Platform">
          {directory && <a className="ph-header-link" href="#tournaments">Tournaments</a>}
          {home && <a className="ph-header-link" href="#tournament-day">How it works</a>}
          <a className="ph-header-link ph-header-contact" href="/contact" aria-current={onContact ? 'page' : undefined}>Contact</a>
          <a className="ph-action ph-action-outline" href={consoleHref} aria-label="Organizer sign in">
            <span className="ph-wide-word">Organizer sign in</span><span className="ph-narrow-word">Sign in</span> <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        </nav>
      </div>
    </header>
  );
}

export function PlatformFooter({ consoleHref, home = false }: { consoleHref: string; home?: boolean }) {
  return (
    <footer className="ph-footer ph-dark">
      <div className="ph-wrap ph-footer-inner">
        <div>
          <PlatformMark href={home ? '#top' : '/'} />
          <p>Built in Guam by{' '}
            <a href="https://shimizu-technology.com" target="_blank" rel="noopener noreferrer">Shimizu Technology</a>
          </p>
          {home && <a href={`mailto:${PLATFORM_CONTACT_EMAIL}`}>{PLATFORM_CONTACT_EMAIL}</a>}
        </div>
        <nav aria-label="Footer">
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href={consoleHref}>Organizer sign in</a>
        </nav>
      </div>
    </footer>
  );
}
