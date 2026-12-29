import { LineButton, LineFooter, LinePageHeader, type LineNavLink } from './LinePrimitives';

export function LineClosedPage({ skin, page, orgName, logoUrl, logoOnPlate, homeTo, backTo, title, message, links }: {
  skin: string;
  page: 'sponsor' | 'donate';
  orgName: string;
  logoUrl: string | null;
  logoOnPlate?: boolean;
  homeTo: string;
  backTo: string;
  links: LineNavLink[];
  title: string;
  message: string;
}) {
  return (
    <div className="line-root st-root flex flex-1 flex-col" data-line-skin={skin} data-line-page={page}>
      <LinePageHeader orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} title={title} links={links} />
      <main className="line-on-paper mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="line-section-rule max-w-xl border-[color:var(--line-rule)] pt-5 text-lg">{message}</p>
        <LineButton to={backTo} variant="brand" className="mt-6">Back to Tournament</LineButton>
      </main>
      <LineFooter orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} links={links} />
    </div>
  );
}
