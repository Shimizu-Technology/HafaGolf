import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ChevronRight, Loader2 } from 'lucide-react';
import { api, ApiError, type PaymentLink } from '../services/api';
import { useOrganization } from '../components/OrganizationProvider';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { ContactLinks } from '../components/themes/sites/SiteParts';
import { brandingLogos, siteLogo } from '../components/themes/sites/siteLogo';
import { siteLinks } from '../components/themes/sites/siteLinks';
import { eventContact, orgContact } from '../components/themes/sites/siteModel';
import { LineFooter, LinePageHeader } from '../components/themes/line/LinePrimitives';
import { useApplyBranding } from '../utils/branding';
import { formatUsdFromCents } from '../utils/employeePricing';
import { getDefaultOrgSlug } from '../utils/tenant';
import { eventDateText, isPriceTentative } from '../utils/tentativeDetails';

type State = NonNullable<PaymentLink['state']> | 'missing' | 'unread' | 'settled' | 'amount';

/** What the server says when there is nothing to pay here, by the code it sends with the refusal. */
const REFUSED: Record<string, State> = {
  link_not_found: 'missing',
  already_paid: 'paid',
  not_payable: 'cancelled',
  payment_closed: 'closed',
  payment_checking: 'checking',
  amount_to_check: 'amount',
};

const WORDS: Record<Exclude<State, 'unpaid' | 'missing' | 'unread'>, [string, string]> = {
  paid: ['This is already paid', 'There is nothing more to pay.'],
  settled: ['Nothing to pay', 'The total for this entry is $0.00, so you’re all set.'],
  checking: ['We’re checking this payment', 'A payment for this entry was started, and it isn’t confirmed yet. Don’t pay again.'],
  amount: ['The amount isn’t confirmed yet', 'The organizer has to confirm what this entry costs. Nothing was charged.'],
  waitlist: ['This entry is on the waitlist', 'There is nothing to pay now. You pay only if a spot opens for you.'],
  cancelled: ['This entry can’t be paid', 'It was cancelled or is on the waitlist. Nothing was charged here.'],
  closed: ['This entry can’t be paid here', 'Ask the organizer about it.'],
};

/** The page behind the payment link in an email. It shows who and what the money is for before anyone pays. */
export function PaymentLinkPage() {
  const { token = '' } = useParams<{ token: string }>();
  const { search } = useLocation();
  const { organization, isLoading: orgLoading } = useOrganization();
  const branding = useApplyBranding(organization, null);

  const [link, setLink] = useState<PaymentLink | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const asked = useRef(0);

  const read = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const answer = await api.getPaymentLink(token);
      if (mine !== asked.current) return;
      setLink(answer);
      // An older API doesn't say, and its checkout can't be used from here.
      setState(answer.state ?? 'closed');
    } catch (error) {
      if (mine !== asked.current) return;
      const code = error instanceof ApiError ? String(error.body.code ?? (error.body.already_paid ? 'already_paid' : error.status === 404 ? 'link_not_found' : '')) : '';
      setState(REFUSED[code] ?? 'unread');
    }
  }, [token]);

  useEffect(() => {
    setLink(null);
    setState(null);
    setNote(null);
    setPaymentUrl(null);
    void read();
  }, [read]);

  // Back from the payment page, some browsers show this page as it was left.
  useEffect(() => {
    const cameBack = async (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      await read();
      setPaymentUrl(null);
      setBusy(false);
    };
    window.addEventListener('pageshow', cameBack);
    return () => window.removeEventListener('pageshow', cameBack);
  }, [read]);

  const checkAgain = async () => {
    setBusy(true);
    await read();
    setBusy(false);
  };

  const pay = async () => {
    if (!link) return;
    setBusy(true);
    setNote(null);
    try {
      const answer = await api.openPaymentLink(token, link.entry_fee_cents);
      const url = answer.checkout_url ?? answer.redirect_url;
      if (url) {
        setPaymentUrl(url);
        window.location.href = url;
        return;
      }
      if (answer.settled) setState('settled');
      else setNote('We couldn’t open the payment page. Nothing was charged. Please try again in a moment.');
    } catch (error) {
      const code = error instanceof ApiError ? String(error.body.code ?? '') : '';
      if (code === 'total_changed') {
        await read();
        setNote('The amount for this entry has changed, so nothing was charged. The amount below is the new one. Pay it only if you agree.');
      } else if (REFUSED[code]) {
        setState(REFUSED[code]);
      } else {
        setNote(error instanceof ApiError ? error.message : 'We couldn’t reach the payment service. Check your connection and try again.');
      }
    }
    setBusy(false);
  };

  if (orgLoading || !state) return <PublicMessage loading title="Opening your payment" />;
  if (state === 'missing') {
    return (
      <PublicMessage title="This payment link doesn’t work" action={{ label: 'Go to the home page', to: `/${search}` }}>
        Check that you opened the whole link from your email. If it still doesn’t work, ask the organizer for a new one.
      </PublicMessage>
    );
  }

  const tournament = link?.tournament;
  const orgName = organization?.name || tournament?.name || '';
  const links = siteLinks(organization?.slug || getDefaultOrgSlug(), tournament?.slug ?? '', search);
  const logos = brandingLogos(branding);
  const { url: logoUrl, plate: logoOnPlate } = siteLogo(branding.themePackId, logos.logoUrl, logos.reversedLogoUrl);
  const ask = eventContact(
    { contact_name: tournament?.contact_name ?? null, contact_phone: tournament?.contact_phone ?? null, contact_email: tournament?.contact_email ?? null },
    organization,
  );
  const amount = link ? formatUsdFromCents(link.entry_fee_cents) : '';
  const free = link?.entry_fee_cents === 0;
  const tentative = Boolean(tournament && isPriceTentative(tournament));
  const lines = link?.amount_lines ?? [];
  const canPay = state === 'unpaid' && link?.pay_with !== 'organizer';
  const [title, line] = state === 'unread'
    ? ['We couldn’t open this payment', 'Nothing was charged. Check your connection and try again.']
    : state === 'unpaid'
      ? canPay ? ['Pay for your entry', 'Check that this is right before you pay.'] : ['Pay the organizer', 'This event doesn’t take card payments online. Ask the organizer how to pay.']
      : WORDS[state];

  return (
    <div data-line-skin={branding.themePack.line.skin} data-line-page="register" className="line-root st-root st-form" data-theme-pack={branding.themePackId} data-static-flow>
      <LinePageHeader
        orgName={orgName}
        logoUrl={logoUrl}
        logoOnPlate={logoOnPlate}
        homeTo={links.hub}
        links={[]}
        backTo={tournament?.slug ? links.event : undefined}
        backLabel={tournament?.slug ? tournament.name : undefined}
        eyebrow={[tournament && eventDateText(tournament), tournament?.location_name].filter(Boolean).join(' · ') || undefined}
        title="Payment"
        subtitle={tournament?.name}
      />
      <main id="content" tabIndex={-1} className="st-in py-8 sm:py-12">
        <div className="max-w-2xl">
          {note && <p role="alert" className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">{note}</p>}
          <div className="st-panel" data-testid="payment-link" data-state={state}>
            <div className="st-panel-head mb-6">
              <h2>{title}</h2>
              <p className="text-sm text-neutral-500">{line}</p>
            </div>
            {link && (
              <div className="p-4 bg-neutral-100 rounded-2xl">
                <p className="text-sm text-neutral-600">Entry for</p>
                <p className="mt-1 break-words font-medium text-neutral-900">{link.golfer.name}</p>
              </div>
            )}
            {link && state === 'unpaid' && (
              <dl className="mt-4 rounded-2xl bg-neutral-100 p-4 text-base text-neutral-900">
                {lines.length > 1 && lines.map((item, index) => (
                  <div key={index} className="flex items-baseline justify-between gap-4 pb-2">
                    <dt className="min-w-0 break-words">{item.name}{item.quantity > 1 && ` × ${item.quantity}`}</dt>
                    <dd className="text-right">{formatUsdFromCents(item.total_cents)}{item.kind === 'entry' && item.total_cents > 0 && tentative && ' (tentative)'}</dd>
                  </div>
                ))}
                <div className={`flex items-baseline justify-between gap-4 ${lines.length > 1 ? 'border-t border-neutral-300 pt-3' : ''}`}>
                  <dt className="text-sm font-medium text-neutral-700">Amount to pay</dt>
                  <dd className="text-right text-xl font-bold">
                    {amount}{!free && tentative && <span className="text-base font-normal text-neutral-700"> (tentative)</span>}
                  </dd>
                </div>
              </dl>
            )}
            {canPay && (
              <button type="button" onClick={pay} disabled={busy} className="line-btn line-btn--brand mt-6 w-full sm:w-auto">
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {free ? 'Confirming...' : 'Opening the payment page...'}</>
                  : <>{free ? 'Confirm this entry' : `Pay ${amount}`}<ChevronRight className="h-4 w-4" aria-hidden="true" /></>}
              </button>
            )}
            {(state === 'checking' || state === 'unread') && (
              <button type="button" onClick={checkAgain} disabled={busy} className="line-btn line-btn--brand mt-6 w-full sm:w-auto">
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking...</> : 'Check again'}
              </button>
            )}
            {paymentUrl && (
              <p className="mt-4 text-base text-neutral-700">
                If it doesn’t open by itself: <a href={paymentUrl} className="line-inline-link">go to the payment page</a>
              </p>
            )}
            {state !== 'paid' && state !== 'settled' && (
              <p className="mt-6 text-base text-neutral-700">
                {state === 'checking' ? 'If you didn’t finish paying, or this doesn’t change, ask the organizer.' : 'Something not right? Ask the organizer.'}
                <span className="block"><ContactLinks contact={ask} /></span>
              </p>
            )}
          </div>
        </div>
      </main>
      <LineFooter orgName={orgName} logoUrl={logoUrl} logoOnPlate={logoOnPlate} homeTo={links.hub} links={[]} contact={orgContact(organization)} />
    </div>
  );
}
