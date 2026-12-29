import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  Printer,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useOrganization } from '../components/OrganizationProvider';
import {
  api,
  PricedSponsorTier,
  SponsorCheckInvoice,
  SponsorTiersListResponse,
  Tournament,
} from '../services/api';
import { useApplyBranding } from '../utils/branding';
import { formatEventDate } from '../utils/dates';
import { withPreservedOrgParam } from '../utils/homepageConfig';
import { getDefaultOrgSlug } from '../utils/tenant';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { brandingLogos, siteLogo } from '../components/themes/sites/siteLogo';
import { LineClosedPage } from '../components/themes/line/LinePageState';
import { siteLinks } from '../components/themes/sites/siteLinks';
import { holeBoardNames, orgContact, siteNav, sitePhase } from '../components/themes/sites/siteModel';
import { LineFooter, LinePageHeader } from '../components/themes/line/LinePrimitives';
import { findHoleTier, fullFieldNote, holeTierCaption } from '../components/themes/line/lineContent';
import { LineTierTable } from '../components/themes/line/LineTierTable';
import { HoleBoard } from '../components/themes/sites/SiteParts';

function formatCurrency(cents: number): string {
  const dollars = cents / 100;
  return dollars.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function SponsorCheckoutPage() {
  const { orgSlug: paramOrgSlug, tournamentSlug } = useParams<{
    orgSlug?: string;
    tournamentSlug?: string;
  }>();
  const [searchParams] = useSearchParams();
  const { search } = useLocation();
  const { organization, isLoading: orgLoading } = useOrganization();
  const orgSlug = paramOrgSlug || organization?.slug || (!orgLoading ? getDefaultOrgSlug() : '');

  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [tiersData, setTiersData] = useState<SponsorTiersListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [featureDisabled, setFeatureDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedTier, setSelectedTier] = useState<PricedSponsorTier | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<'card' | 'check'>('card');
  const [companyName, setCompanyName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [description, setDescription] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [generatedInvoice, setGeneratedInvoice] = useState<SponsorCheckInvoice | null>(null);

  const checkoutState = searchParams.get('checkout');
  const branding = useApplyBranding(organization, tournament);
  const pack = branding.themePack;

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [logoFile]);

  useEffect(() => {
    if (!paramOrgSlug && orgLoading) return;
    let cancelled = false;

    async function load() {
      if (!orgSlug) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      setFeatureDisabled(false);

      try {
        let resolvedTournament: Tournament | null = null;
        if (tournamentSlug) {
          resolvedTournament = await api.getOrganizationTournament(orgSlug, tournamentSlug);
        } else {
          const list = await api.getOrganizationTournaments(orgSlug);
          resolvedTournament = list.find((t) => t.status === 'open') || list[0] || null;
        }

        if (cancelled) return;
        if (!resolvedTournament) {
          setError('No active tournament found for sponsorship checkout.');
          setLoading(false);
          return;
        }

        setTournament(resolvedTournament);

        if (resolvedTournament.features && resolvedTournament.features.sponsor_checkout === false) {
          setFeatureDisabled(true);
          setLoading(false);
          return;
        }

        try {
          const res = await api.getSponsorTiers(resolvedTournament.id);
          if (!cancelled) {
            setTiersData(res);
          }
        } catch (err) {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : 'Unable to load sponsorship tiers';
          if (message.toLowerCase().includes('disabled') || message.includes('403')) {
            setFeatureDisabled(true);
          } else {
            setError(message);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load tournament');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [orgLoading, paramOrgSlug, orgSlug, tournamentSlug]);

  // "Sponsor a hole" opens at that level, not at the top of the list.
  useEffect(() => {
    if (tiersData && window.location.hash.startsWith('#level-')) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [tiersData]);

  // The panel takes the keyboard while it is open, Escape closes it, and focus goes back to the button that opened it.
  const dialogRef = useRef<HTMLDivElement>(null);
  const panelOpen = Boolean(selectedTier);
  const busy = useRef(false);
  busy.current = submitting;
  useEffect(() => {
    if (!panelOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy.current) setSelectedTier(null);
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const stops = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href]')];
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement !== edge && !(event.shiftKey && document.activeElement === dialogRef.current)) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [panelOpen]);

  const isOfflineMode = tiersData?.payment_mode === 'offline';
  const allowCheckInvoice = tiersData?.allow_sponsor_check_invoice !== false;

  const openTierModal = (tier: PricedSponsorTier) => {
    setSelectedTier(tier);
    setCheckoutError(null);
    setLogoFile(null);
    setPaymentChoice(isOfflineMode ? 'check' : 'card');
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tournament || !selectedTier) return;

    setSubmitting(true);
    setCheckoutError(null);
    try {
      if (paymentChoice === 'check') {
        const res = await api.reserveSponsorTierByCheck(tournament.id, selectedTier.id, {
          name: companyName.trim(),
          email: contactEmail.trim(),
          website_url: websiteUrl.trim() || undefined,
          description: description.trim() || undefined,
          logoFile,
        });

        setGeneratedInvoice(res.invoice);
        setSelectedTier(null);
        setLogoFile(null);

        // Refresh tier remaining counts
        try {
          const refreshed = await api.getSponsorTiers(tournament.id);
          setTiersData(refreshed);
        } catch {
          // Non-fatal
        }
        return;
      }

      const res = await api.checkoutSponsorTier(tournament.id, selectedTier.id, {
        name: companyName.trim(),
        email: contactEmail.trim(),
        website_url: websiteUrl.trim() || undefined,
        description: description.trim() || undefined,
      });

      if (res.checkout_url) {
        window.location.href = res.checkout_url;
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to start sponsorship checkout');
    } finally {
      setSubmitting(false);
    }
  };

  if (orgLoading || loading) return <PublicMessage loading title="Loading sponsor levels" />;

  const backHref = tournament ? `/${tournament.slug}` : '/';
  const logos = brandingLogos(branding);
  const logo = siteLogo(pack.id, logos.logoUrl, logos.reversedLogoUrl);

  // Checkout switched off, or on with no level to choose: either way nothing can be sponsored here today.
  const nothingToSponsor = tiersData?.sponsor_tiers.length === 0 && !checkoutState && !generatedInvoice;
  // From the morning of play nobody can promise a sign or a playing spot, so the organizer takes it from here.
  const played = Boolean(tournament) && ['live', 'finished'].includes(sitePhase(tournament!));
  // A payment or an invoice someone comes back to is still shown, without anything new to buy.
  if ((featureDisabled || nothingToSponsor || (played && !checkoutState && !generatedInvoice)) && tournament) {
    return (
      <LineClosedPage
        skin={pack.line.skin}
        page="sponsor"
        orgName={organization?.name || tournament.name}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={withPreservedOrgParam('/', search)}
        backTo={withPreservedOrgParam(backHref, search)}
        links={siteNav(tournament, siteLinks(orgSlug, tournament.slug, search))}
        tournament={tournament}
        contact={orgContact(organization)}
      />
    );
  }

  if (error || !tournament) {
    return (
      <PublicMessage title="Unable to Load Sponsorships" action={{ label: 'Back to events', to: withPreservedOrgParam('/', search) }}>
        {error || 'Tournament not found.'}
      </PublicMessage>
    );
  }

  const tiers = tiersData?.sponsor_tiers || [];
  const fullField = tournament ? fullFieldNote(tournament, tiers) : null;
  const taxEnabled = Boolean(tiersData?.tax_receipt_enabled);
  const fmvPerPlayer = tiersData?.fmv_per_player_cents ?? 0;
  const canSelfReserve = !isOfflineMode || allowCheckInvoice;
  const lineLinks = siteLinks(orgSlug, tournament.slug, search);
  const lineHoleTier = findHoleTier(tiers);
  const tierActionLabel = (tier: PricedSponsorTier) =>
    tier.sold_out
      ? 'Sold Out'
      : !canSelfReserve
        ? 'Contact Organizer to Sponsor'
        : isOfflineMode
          ? 'Reserve & Generate Invoice'
          : 'Sponsor This Tier';

  return (
    <div
      data-line-skin={pack.line?.skin}
      data-line-page="sponsor"
      className="line-root st-root print:bg-white"
      data-theme-pack={pack.id}
    >
      <div className="print:hidden">
        <LinePageHeader
          orgName={organization?.name || tournament.name}
          logoUrl={logo.url}
          logoOnPlate={logo.plate}
          homeTo={lineLinks.hub}
          links={siteNav(tournament, lineLinks)}
          backTo={lineLinks.event}
          backLabel={tournament.name}
          eyebrow={tournament.event_date ? formatEventDate(tournament.event_date) : undefined}
          title={played ? 'Your sponsorship' : 'Become a Sponsor'}
          subtitle={played ? undefined
            : `Support ${organization?.name || tournament.name}. Pick a tier, see what it includes, and reserve it online.`}
        />
      </div>
      <main
        id="content"
        tabIndex={-1}
        className="st-in py-12 sm:py-16 print:max-w-none print:px-0 print:py-0"
      >
        {/* Printable Itemized Check Invoice */}
        {generatedInvoice && (
          <section
            data-testid="sponsor-check-invoice"
            className={`mb-10 rounded-2xl border border-neutral-200 bg-white shadow-sm overflow-hidden print:border-0 print:shadow-none print:rounded-none line-on-paper`}
          >
            <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
              <div className="flex items-start gap-2.5 text-sm text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Sponsorship Tier Reserved!</p>
                  <p className="text-emerald-800">
                    Print or save this invoice to submit with your check. Once received, the organizer will activate your sponsorship and send your Sponsor Portal link.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
                >
                  <Printer className="w-4 h-4" />
                  Print / Save Invoice PDF
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratedInvoice(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Done
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-neutral-200 pb-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Sponsorship Invoice
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-neutral-900">
                    {generatedInvoice.organization_name}
                  </h2>
                  <p className="text-sm text-neutral-600 mt-0.5">
                    {generatedInvoice.tournament_name}
                    {generatedInvoice.event_date ? ` · ${formatEventDate(generatedInvoice.event_date)}` : ''}
                  </p>
                  {generatedInvoice.location_name && (
                    <p className="text-xs text-neutral-500">{generatedInvoice.location_name}</p>
                  )}
                </div>
                <div className="sm:text-right space-y-1">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                    Pending Check — Tier Reserved
                  </span>
                  <p className="text-sm font-mono font-semibold text-neutral-900">
                    {generatedInvoice.invoice_number}
                  </p>
                  {generatedInvoice.invoiced_at && (
                    <p className="text-xs text-neutral-500">
                      Issued: {new Date(generatedInvoice.invoiced_at).toLocaleDateString()}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">
                    Bill To (Sponsor)
                  </p>
                  <div className="flex items-center gap-3">
                    {generatedInvoice.sponsor_logo_url && (
                      <img
                        src={generatedInvoice.sponsor_logo_url}
                        alt={generatedInvoice.sponsor_name}
                        className="h-12 w-12 rounded-lg bg-white border border-neutral-200 object-contain p-1 shrink-0"
                      />
                    )}
                    <div>
                      <p className="font-semibold text-neutral-900">{generatedInvoice.sponsor_name}</p>
                      <p className="text-sm text-neutral-600">{generatedInvoice.sponsor_email}</p>
                      {generatedInvoice.sponsor_website_url && (
                        <p className="text-xs text-neutral-500">{generatedInvoice.sponsor_website_url}</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-brand-50/50 border border-brand-200 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-brand-700 mb-2">
                    Make Check Payable To
                  </p>
                  <p className="font-bold text-neutral-900 text-base">
                    {generatedInvoice.checks_payable_to}
                  </p>
                  <p className="text-xs text-neutral-600 mt-1">
                    Please write invoice <strong className="font-mono">{generatedInvoice.invoice_number}</strong> on the check memo line.
                  </p>
                  {(generatedInvoice.contact_name || generatedInvoice.contact_email || generatedInvoice.contact_phone) && (
                    <p className="text-xs text-neutral-600 mt-2">
                      Questions:{' '}
                      {[generatedInvoice.contact_name, generatedInvoice.contact_email, generatedInvoice.contact_phone]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-neutral-200">
                <table className="w-full text-sm">
                  <thead className="bg-neutral-50 border-b border-neutral-200 text-left text-xs font-semibold uppercase tracking-wider text-neutral-500">
                    <tr>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    <tr>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-neutral-900">{generatedInvoice.tier_label}</p>
                        {generatedInvoice.tier_description && (
                          <p className="text-xs text-neutral-600 mt-0.5">{generatedInvoice.tier_description}</p>
                        )}
                        {generatedInvoice.included_player_slots > 0 && (
                          <p className="text-xs font-medium text-brand-700 mt-1">
                            Includes {generatedInvoice.included_player_slots} player{' '}
                            {generatedInvoice.included_player_slots === 1 ? 'slot' : 'slots'}
                          </p>
                        )}
                        {generatedInvoice.benefits.length > 0 && (
                          <ul className="mt-2 space-y-0.5 text-xs text-neutral-600">
                            {generatedInvoice.benefits.map((b, idx) => (
                              <li key={idx}>• {b}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-neutral-900 align-top">
                        {formatCurrency(generatedInvoice.amount_cents)}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot className="bg-neutral-50 border-t border-neutral-200">
                    <tr>
                      <td className="px-4 py-3 font-semibold text-neutral-900">Total Amount Due</td>
                      <td className="px-4 py-3 text-right text-lg font-bold text-brand-700">
                        {formatCurrency(generatedInvoice.amount_cents)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {generatedInvoice.tax_receipt && (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-xs text-neutral-600 space-y-1">
                  <p className="font-semibold text-neutral-800">IRS Quid-Pro-Quo Contribution Notice</p>
                  <p>
                    Estimated Fair Market Value (goods/services provided):{' '}
                    <strong>{formatCurrency(generatedInvoice.tax_receipt.fmv_cents)}</strong> ·
                    Estimated tax-deductible contribution:{' '}
                    <strong>{formatCurrency(generatedInvoice.tax_receipt.deductible_cents)}</strong>
                    {generatedInvoice.tax_receipt.tax_org_ein
                      ? ` (EIN: ${generatedInvoice.tax_receipt.tax_org_ein})`
                      : ''}.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        <div className={generatedInvoice ? 'print:hidden' : undefined}>
          {checkoutState === 'success' && (
            <div className="mb-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-900">
                <p className="font-semibold">Thank you for your sponsorship!</p>
                <p className="mt-1 text-emerald-800">
                  Your payment is being confirmed. If your tier includes player slots, you will receive a
                  Sponsor Portal access link at your contact email to enter your players.
                </p>
                <Link
                  to="/sponsor-portal"
                  className="mt-2 inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                >
                  Open Sponsor Portal
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          )}

          {checkoutState === 'cancelled' && (
            <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 flex items-start gap-3 text-sm text-amber-900">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Checkout was cancelled</p>
                <p className="mt-1 text-amber-800">
                  No charge was made.{!played && ' Choose a sponsorship tier below whenever you are ready.'}
                </p>
              </div>
            </div>
          )}

          {isOfflineMode && !allowCheckInvoice && !played && (
            <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 flex items-start gap-3 text-sm text-amber-900">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Offline Sponsorship Reservations</p>
                <p className="mt-1 text-amber-800">
                  Online checkout is not enabled for this organization. To reserve a sponsorship tier, please contact{' '}
                  {tournament.contact_name || organization?.name || 'the tournament organizer'}
                  {tournament.contact_email ? ` at ${tournament.contact_email}` : ''}
                  {tournament.contact_phone ? ` (${tournament.contact_phone})` : ''}.
                </p>
              </div>
            </div>
          )}

          {played ? (
            <p className="line-on-paper text-lg line-muted">Online sponsorships are closed for this event.</p>
          ) : tiers.length > 0 ? (
            <div className="line-on-paper">
              {fullField && <p className="st-tiers-note">{fullField}</p>}
              <LineTierTable
                tiers={tiers}
                renderAction={(tier) => (
                  <button
                    type="button"
                    aria-label={`${tierActionLabel(tier)}: ${tier.label}, ${formatCurrency(tier.price_cents)}`}
                    disabled={tier.sold_out || !canSelfReserve}
                    onClick={() => openTierModal(tier)}
                    className={`line-btn w-full ${tier.sold_out || !canSelfReserve ? 'line-btn--ghost' : 'line-btn--outline'}`}
                  >
                    {tierActionLabel(tier)}
                  </button>
                )}
              />
              {lineHoleTier && (
                <div className="mt-14">
                  <h2 className="line-heading text-3xl text-[color:var(--line-brand)] sm:text-4xl">Tee boxes</h2>
                  <div className="mt-6">
                    <HoleBoard tier={lineHoleTier} totalHoles={tournament.total_holes} sponsors={holeBoardNames(tournament, lineHoleTier)} />
                    <p className="mt-4 text-lg line-muted">{holeTierCaption(lineHoleTier, tournament.total_holes)}</p>
                  </div>
                </div>
              )}
              {allowCheckInvoice && tiersData?.checks_payable_to && (
                <p className="mt-10 max-w-2xl border-l-2 border-[color:var(--line-brand)] pl-4 line-muted">
                  Paying by check? Reserve a tier and we'll create an invoice. Checks are payable to{' '}
                  <strong className="font-semibold text-[color:var(--line-ink)]">{tiersData.checks_payable_to}</strong>.
                </p>
              )}
            </div>
          ) : (
            <div className="line-on-paper">
              <h2 className="line-heading text-3xl text-[color:var(--line-brand)] sm:text-4xl">No sponsor levels online yet</h2>
              <p className="mt-3 max-w-xl text-lg line-muted">
                Sponsorship packages for this event are being finalized. Please contact the organizer for details.
              </p>
            </div>
          )}
        </div>
      </main>

      <div className="print:hidden">
        <LineFooter
          orgName={organization?.name || tournament.name}
          logoUrl={logo.url}
          logoOnPlate={logo.plate}
          homeTo={lineLinks.hub}
          links={siteNav(tournament, lineLinks)}
          contact={orgContact(organization)}
        />
      </div>

      {selectedTier && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !submitting && setSelectedTier(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sponsor-checkout-title"
            ref={dialogRef}
            tabIndex={-1}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto line-on-paper focus:outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">
                  Sponsorship Checkout
                </p>
                <h2 id="sponsor-checkout-title" className="text-xl font-bold text-neutral-900 mt-0.5">
                  {selectedTier.label} — {formatCurrency(selectedTier.price_cents)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setSelectedTier(null)}
                aria-label="Close"
                className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {fullFieldNote(tournament, [selectedTier]) && (
              <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
                {fullFieldNote(tournament, [selectedTier])}
              </p>
            )}

            {checkoutError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {checkoutError}
              </div>
            )}

            {/* Payment Method Toggle */}
            {allowCheckInvoice && !isOfflineMode && (
              <div className="mb-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment method">
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentChoice === 'card'}
                  onClick={() => setPaymentChoice('card')}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                    paymentChoice === 'card'
                      ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600/20'
                      : 'border-neutral-500 hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-neutral-900">
                    <CreditCard className="w-4 h-4 text-brand-600" />
                    Pay Online by Card
                  </div>
                  <p className="text-xs text-neutral-600">Instant confirmation &amp; portal access</p>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentChoice === 'check'}
                  onClick={() => setPaymentChoice('check')}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                    paymentChoice === 'check'
                      ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600/20'
                      : 'border-neutral-500 hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-neutral-900">
                    <FileText className="w-4 h-4 text-brand-600" />
                    Reserve &amp; Pay by Check
                  </div>
                  <p className="text-xs text-neutral-600">Holds tier &amp; generates invoice</p>
                </button>
              </div>
            )}

            <form onSubmit={handleCheckoutSubmit} className="space-y-4">
              <div>
                <label htmlFor="sponsor-name" className="block text-sm font-medium text-neutral-700 mb-1">
                  Company or Sponsor Name *
                </label>
                <input
                  id="sponsor-name"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Island Builders"
                  className="line-input"
                />
              </div>

              <div>
                <label htmlFor="sponsor-email" className="block text-sm font-medium text-neutral-700 mb-1">
                  Contact Email *{' '}
                  <span className="text-xs font-normal text-neutral-600">
                    (used for receipt &amp; Sponsor Portal access)
                  </span>
                </label>
                <input
                  id="sponsor-email"
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="sponsor@company.com"
                  className="line-input"
                />
              </div>

              <div>
                <label htmlFor="sponsor-website" className="block text-sm font-medium text-neutral-700 mb-1">
                  Website URL <span className="text-xs font-normal text-neutral-600">(optional)</span>
                </label>
                <input
                  id="sponsor-website"
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://company.com"
                  className="line-input"
                />
              </div>

              <div>
                <label htmlFor="sponsor-note" className="block text-sm font-medium text-neutral-700 mb-1">
                  Short Recognition Note{' '}
                  <span className="text-xs font-normal text-neutral-600">(optional)</span>
                </label>
                <textarea
                  id="sponsor-note"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional tagline or recognition message"
                  className="line-input"
                />
              </div>

              {paymentChoice === 'check' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-neutral-700 mb-1">
                      Company Logo <span className="text-xs font-normal text-neutral-600">(optional, PNG/JPEG/SVG)</span>
                    </label>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-500 bg-neutral-50 px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100">
                        <Upload className="w-4 h-4 text-brand-600" />
                        {logoFile ? 'Change Logo' : 'Upload Logo'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                          className="sr-only"
                          onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      {logoPreviewUrl && (
                        <div className="flex items-center gap-2">
                          <img
                            src={logoPreviewUrl}
                            alt="Logo preview"
                            className="h-10 w-10 rounded-lg border border-neutral-200 object-contain bg-white p-0.5"
                          />
                          <button
                            type="button"
                            onClick={() => setLogoFile(null)}
                            className="text-xs text-red-600 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                    <p className="font-semibold">Check Payment Instructions</p>
                    <p className="mt-1">
                      Make checks payable to{' '}
                      <strong>{tiersData?.checks_payable_to || organization?.name || tournament.name}</strong>.
                      Your sponsorship spot is reserved immediately and activated once your check is marked received.
                    </p>
                  </div>
                </>
              )}

              {taxEnabled && selectedTier.price_cents > 7500 && (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-xs text-neutral-600 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-neutral-800">
                    <ShieldCheck className="w-4 h-4 text-brand-600" />
                    IRS Quid-Pro-Quo Receipt Estimate
                  </div>
                  <p>
                    Estimated Fair Market Value (FMV):{' '}
                    <span className="font-medium text-neutral-900">
                      {formatCurrency(fmvPerPlayer * selectedTier.included_player_slots)}
                    </span>{' '}
                    · Estimated tax-deductible portion:{' '}
                    <span className="font-medium text-neutral-900">
                      {formatCurrency(
                        Math.max(selectedTier.price_cents - fmvPerPlayer * selectedTier.included_player_slots, 0)
                      )}
                    </span>
                    {tiersData?.tax_org_ein ? ` (EIN: ${tiersData.tax_org_ein})` : ''}.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setSelectedTier(null)}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl border border-neutral-500 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[48px] items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 text-brand-foreground text-sm font-semibold hover:bg-brand-700 disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {paymentChoice === 'check' ? 'Generating Invoice...' : 'Redirecting...'}
                    </>
                  ) : paymentChoice === 'check' ? (
                    <>
                      <FileText className="w-4 h-4" />
                      Reserve &amp; Generate Invoice
                    </>
                  ) : (
                    <>
                      Continue to Payment
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
