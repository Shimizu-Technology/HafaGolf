import type { ReactNode } from 'react';
import { LineButton, LineFooter, LinePageHeader, type LineNavLink } from './LinePrimitives';
import { AlertCircle } from 'lucide-react';

function preloadLineFont(label: HTMLParagraphElement | null) {
  if (!label) return;
  const { fontFamily, fontWeight } = getComputedStyle(label);
  void label.ownerDocument.fonts?.load(`${fontWeight} 12px ${fontFamily}`).catch(() => {});
}

export function LineLoading({ label, skin }: { label: string; skin?: string }) {
  if (skin) {
    return (
      <div data-line-skin={skin} className="line-root min-h-screen px-6 pt-16">
        <p ref={preloadLineFont} role="status" className="line-label line-section-rule line-muted mx-auto max-w-lg border-[color:var(--line-rule)] pt-4">
          {label}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center" role="status">
        <div aria-hidden="true" className="animate-spin rounded-full h-10 w-10 border-2 border-brand-600/20 border-t-brand-600 mx-auto" />
        <p className="mt-5 text-sm text-neutral-500 tracking-wide uppercase">{label}</p>
      </div>
    </div>
  );
}

export function LineUnavailable({ title, message, children }: { title: string; message: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center max-w-md px-6">
        <AlertCircle className="w-12 h-12 text-neutral-300 mx-auto mb-6" strokeWidth={1.5} aria-hidden="true" />
        <h1 className="text-2xl font-semibold text-neutral-900 tracking-tight">{title}</h1>
        <p className="mt-3 text-neutral-500 leading-relaxed">{message}</p>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export function LineClosedPage({ skin, page, orgName, logoUrl, homeTo, backTo, title, message, links }: {
  skin: string;
  page: 'sponsor' | 'donate';
  orgName: string;
  logoUrl: string | null;
  homeTo: string;
  backTo: string;
  links: LineNavLink[];
  title: string;
  message: string;
}) {
  return (
    <div className="line-root flex min-h-screen flex-col" data-line-skin={skin} data-line-page={page}>
      <LinePageHeader orgName={orgName} logoUrl={logoUrl} homeTo={homeTo} title={title} links={links} />
      <main className="line-on-paper mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="line-section-rule max-w-xl border-[color:var(--line-rule)] pt-5 text-lg">{message}</p>
        <LineButton to={backTo} variant="brand" className="mt-6">Back to Tournament</LineButton>
      </main>
      <LineFooter orgName={orgName} logoUrl={logoUrl} homeTo={homeTo} links={links} />
    </div>
  );
}
