import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { getOrganizerConsoleHref } from '../../utils/adminHost';
import { PlatformFooter, PlatformHeader } from './PlatformChrome';


export function PlatformSubpageLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const consoleHref = getOrganizerConsoleHref();

  return (
    <div className="ph-root min-h-screen flex flex-col">
      <PlatformHeader consoleHref={consoleHref} onContact={window.location.pathname === '/contact'} />
      <main id="platform-content" tabIndex={-1} className="flex-1">
        <div className="ph-subhead ph-dark">
          <div className="ph-wrap">
            <a href="/" className="ph-action ph-action-text">
              <ArrowLeft aria-hidden="true" size={16} /> Back to HafaGolf
            </a>
            <h1 className="ph-display">{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className="ph-wrap ph-subbody">{children}</div>
      </main>
      <PlatformFooter consoleHref={consoleHref} />
    </div>
  );
}
