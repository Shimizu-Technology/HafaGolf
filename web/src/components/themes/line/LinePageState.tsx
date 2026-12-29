import type { Tournament } from '../../../services/api';
import { buildEventFacts } from './lineContent';
import { LineButton, LineFooter, LinePageHeader, type LineNavLink } from './LinePrimitives';
import { ScorecardFacts } from './Scorecard';
import { SaveTheDate } from '../sites/SaveTheDate';
import { sitePhase, supportClosedCopy, supportResultCopy, type SiteContact } from '../sites/siteModel';

/** Sponsor and donate pages while the organizer has them switched off. */
export function LineClosedPage({ skin, page, tournament, orgName, logoUrl, logoOnPlate, homeTo, backTo, links, contact, result = null }: {
  skin: string;
  page: 'sponsor' | 'donate';
  tournament: Tournament;
  orgName: string;
  logoUrl: string | null;
  logoOnPlate?: boolean;
  homeTo: string;
  backTo: string;
  links: LineNavLink[];
  contact?: SiteContact;
  /** How a payment ended, for someone the payment page has just sent back. */
  result?: string | null;
}) {
  const ended = supportResultCopy(result, page);
  const closed = supportClosedCopy(tournament, page);
  const copy = ended ? { ...closed, ...ended, ask: 'Questions? Contact', opens: null } : closed;
  const played = ['live', 'finished'].includes(sitePhase(tournament));
  const email = tournament.contact_email || contact?.email;
  const phone = tournament.contact_phone || contact?.phone;
  return (
    <div className="line-root st-root flex flex-1 flex-col" data-line-skin={skin} data-line-page={page}>
      <LinePageHeader
        orgName={orgName}
        logoUrl={logoUrl}
        logoOnPlate={logoOnPlate}
        homeTo={homeTo}
        links={links}
        backTo={backTo}
        backLabel={tournament.name}
        title={copy.title}
        subtitle={copy.message}
      >
        <ScorecardFacts facts={buildEventFacts(tournament).filter((fact) => fact.label === 'Date' || fact.label === 'Start')} className="mt-8" />
      </LinePageHeader>
      <main id="content" tabIndex={-1} className="line-on-paper st-in flex-1 py-12 sm:py-16">
        <div className="st-closed">
          {copy.opens && (
            <p className="st-closed-date"><span>{copy.opens.label}</span> <strong>{copy.opens.date}</strong></p>
          )}
          {(email || phone) && (
            <p className="text-lg">
              {copy.ask}{' '}
              {email && <a className="line-inline-link" href={`mailto:${email}`}>{email}</a>}
              {email && phone && ' or '}
              {phone && <a className="line-inline-link" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>}
            </p>
          )}
          <LineButton to={backTo} variant="brand">See the event details</LineButton>
          {!played && <SaveTheDate tournament={tournament} eventPath={backTo} quiet />}
        </div>
      </main>
      <LineFooter orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={homeTo} links={links} contact={contact} />
    </div>
  );
}
