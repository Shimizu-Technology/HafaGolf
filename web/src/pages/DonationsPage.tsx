import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  DollarSign,
  Heart,
  Loader2,
  MessageSquareHeart,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useOrganization } from '../components/OrganizationProvider';
import { PublicHero } from '../components/PublicHero';
import { api, DonationSummaryResponse, Tournament } from '../services/api';
import { resolvePublicImageUrl, useApplyBranding } from '../utils/branding';
import { formatDate, formatEventDate } from '../utils/dates';
import { withPreservedOrgParam } from '../utils/homepageConfig';
import { getDefaultOrgSlug } from '../utils/tenant';
import { siteLogo } from '../components/themes/sites/siteLogo';
import { LineClosedPage } from '../components/themes/line/LinePageState';
import { LineFooter, LinePageHeader, LineTextLink } from '../components/themes/line/LinePrimitives';
import { lineNavLinks } from '../components/themes/line/lineContent';

const PRESET_AMOUNTS_CENTS = [2500, 5000, 10000, 25000, 50000];

function formatCurrency(cents: number): string {
  const dollars = cents / 100;
  return dollars.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function DonationsPage() {
  const { orgSlug: paramOrgSlug, tournamentSlug } = useParams<{
    orgSlug?: string;
    tournamentSlug?: string;
  }>();
  const [searchParams] = useSearchParams();
  const { search } = useLocation();
  const { organization, isLoading: orgLoading } = useOrganization();
  const orgSlug = paramOrgSlug || organization?.slug || (!orgLoading ? getDefaultOrgSlug() : '');

  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [summary, setSummary] = useState<DonationSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [featureDisabled, setFeatureDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedPresetCents, setSelectedPresetCents] = useState<number | null>(10000);
  const [customDollars, setCustomDollars] = useState('');
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorPhone, setDonorPhone] = useState('');
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const checkoutState = searchParams.get('checkout');
  const branding = useApplyBranding(organization, tournament);
  const pack = branding.themePack;

  const loadData = useCallback(async () => {
    if (!paramOrgSlug && orgLoading) return;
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

      if (!resolvedTournament) {
        setError('No active tournament found for donations.');
        setLoading(false);
        return;
      }

      setTournament(resolvedTournament);

      if (resolvedTournament.features && resolvedTournament.features.donations === false) {
        setFeatureDisabled(true);
        setLoading(false);
        return;
      }

      try {
        const res = await api.getDonationsSummary(resolvedTournament.id);
        setSummary(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load donations';
        if (msg.toLowerCase().includes('disabled') || msg.includes('403')) {
          setFeatureDisabled(true);
        } else {
          setError(msg);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tournament');
    } finally {
      setLoading(false);
    }
  }, [orgLoading, paramOrgSlug, orgSlug, tournamentSlug]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const effectiveAmountCents =
    selectedPresetCents !== null
      ? selectedPresetCents
      : Math.round((Number.parseFloat(customDollars) || 0) * 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tournament) return;

    if (!donorName.trim()) {
      setSubmitError('Please enter your name.');
      return;
    }
    if (effectiveAmountCents < 100) {
      setSubmitError('Please choose or enter a donation of at least $1.00.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await api.checkoutDonation(tournament.id, {
        donor_name: donorName.trim(),
        donor_email: donorEmail.trim() || undefined,
        donor_phone: donorPhone.trim() || undefined,
        amount_cents: effectiveAmountCents,
        anonymous,
        message: message.trim() || undefined,
      });

      if (res.checkout_url) {
        window.location.href = res.checkout_url;
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to start donation checkout');
    } finally {
      setSubmitting(false);
    }
  };

  if (orgLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-brand-600 mx-auto" />
          <p className="mt-4 text-sm text-neutral-500">Loading donations...</p>
        </div>
      </div>
    );
  }

  const backHref = tournament ? `/${tournament.slug}` : '/';
  const logo = siteLogo(pack.id, branding.organizationLogoUrl || resolvePublicImageUrl(branding.logoUrl), branding.reversedLogoUrl);

  if (featureDisabled && tournament) {
    return (
      <LineClosedPage
        skin={pack.line.skin}
        page="donate"
        orgName={organization?.name || tournament.name}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={withPreservedOrgParam('/', search)}
        backTo={withPreservedOrgParam(backHref, search)}
        links={lineNavLinks(tournament, {
          event: withPreservedOrgParam(backHref, search),
          sponsor: withPreservedOrgParam(`/${orgSlug}/tournaments/${tournament.slug}/sponsor`, search),
          donate: withPreservedOrgParam(`/${orgSlug}/tournaments/${tournament.slug}/donate`, search),
        })}
        title="Donations Unavailable"
        message="Online donations are not currently enabled for this event."
      />
    );
  }

  if (error || !tournament || !summary) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-neutral-200 p-8 text-center shadow-sm">
          <AlertCircle className="w-10 h-10 text-neutral-300 mx-auto mb-4" />
          <h1 className="text-xl font-semibold text-neutral-900">Unable to Load Donations</h1>
          <p className="mt-2 text-sm text-neutral-600">{error || 'Tournament not found.'}</p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold bg-brand-600 text-brand-foreground hover:bg-brand-700 transition-colors"
          >
            Back to Events
          </Link>
        </div>
      </div>
    );
  }

  const orgName = organization?.name || tournament.name;
  const lineLinks = {
    hub: withPreservedOrgParam('/', search),
    event: withPreservedOrgParam(backHref, search),
    sponsor: withPreservedOrgParam(`/${orgSlug}/tournaments/${tournament.slug}/sponsor`, search),
    donate: withPreservedOrgParam(`/${orgSlug}/tournaments/${tournament.slug}/donate`, search),
  };
  const crestNav = lineNavLinks(tournament, lineLinks);
  const isOffline = summary.payment_mode === 'offline';
  const hasGifts = summary.total_raised_cents > 0 && summary.donor_count > 0;
  const labelClass = 'block text-sm font-semibold text-[color:var(--line-ink)] mb-1.5';
  const noteClass = 'font-normal line-muted';

  return (
    <div data-line-skin={pack.line?.skin} className="line-root st-root" data-theme-pack={pack.id} data-line-page="donate">
      <LinePageHeader
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={lineLinks.hub}
        links={crestNav}
        backTo={lineLinks.event}
        backLabel={tournament.name}
        eyebrow={tournament.event_date ? formatEventDate(tournament.event_date) : undefined}
        title="Donate"
        subtitle={`Make a direct donation to ${orgName}.`}
      />

      <main className="line-on-paper mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
        {checkoutState === 'success' && (
          <div role="status" className="mb-10 flex items-start gap-3 border-l-2 border-[color:var(--line-brand)] pl-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--line-brand)]" aria-hidden="true" />
            <div>
              <p className="font-semibold">Thank you for your generous donation!</p>
              <p className="mt-1 line-muted">Your contribution is being processed and will appear on the donor wall shortly.</p>
            </div>
          </div>
        )}
        {checkoutState === 'cancelled' && (
          <div role="status" className="mb-10 flex items-start gap-3 border-l-2 border-[color:var(--line-rule-strong)] pl-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 line-muted" aria-hidden="true" />
            <div>
              <p className="font-semibold">Donation checkout cancelled</p>
              <p className="mt-1 line-muted">No charge was made. You can try again below.</p>
            </div>
          </div>
        )}
        {isOffline && (
          <div className="mb-10 border-l-2 border-[color:var(--line-brand)] pl-4">
            <p className="font-semibold">Offline Donations Only</p>
            <p className="mt-1 line-muted">
              Online card donations are not enabled for this organization. To make a cash or check contribution, please
              contact {tournament.contact_name || organization?.name || 'the tournament organizer'}
              {tournament.contact_email ? ` at ${tournament.contact_email}` : ''}
              {tournament.contact_phone ? ` (${tournament.contact_phone})` : ''}.
            </p>
          </div>
        )}

        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-16">
          <form onSubmit={handleSubmit} className="min-w-0" aria-labelledby="line-donate-title">
            <h2 id="line-donate-title" className="line-heading text-3xl text-[color:var(--line-brand)] sm:text-4xl">
              Make a donation
            </h2>
            {submitError && (
              <p role="alert" className="mt-5 border-l-2 border-red-700 pl-4 text-sm text-red-800">
                {submitError}
              </p>
            )}

            <fieldset className="mt-6 border-0 p-0">
              <legend className="line-label line-muted">Select an amount</legend>
              <div className="mt-3 grid grid-cols-3 border-l border-t border-[color:var(--line-rule-strong)] sm:grid-cols-5">
                {PRESET_AMOUNTS_CENTS.map((cents) => {
                  const active = selectedPresetCents === cents;
                  return (
                    <button
                      key={cents}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedPresetCents(cents);
                        setCustomDollars('');
                      }}
                      className={`line-num min-h-[56px] border-b border-r border-[color:var(--line-rule-strong)] text-2xl transition-colors duration-150 ${
                        active
                          ? 'bg-[color:var(--line-brand)] text-white'
                          : 'bg-white/70 text-[color:var(--line-ink)] [@media(hover:hover)]:hover:bg-white'
                      }`}
                    >
                      {formatCurrency(cents)}
                    </button>
                  );
                })}
              </div>
              <label className="mt-4 block">
                <span className="sr-only">Custom amount in dollars</span>
                <span className="relative block">
                  <span aria-hidden="true" className="line-num pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg line-muted">
                    $
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="0.01"
                    value={customDollars}
                    onChange={(e) => {
                      setCustomDollars(e.target.value);
                      setSelectedPresetCents(null);
                    }}
                    placeholder="Or enter a custom amount (e.g. 75.00)"
                    className="line-input !pl-8"
                  />
                </span>
              </label>
            </fieldset>

            <div className="mt-8 space-y-5">
              <label className="block">
                <span className={labelClass}>Your Name *</span>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  placeholder="Full name or family name"
                  className="line-input"
                />
              </label>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className={labelClass}>
                    Email <span className={noteClass}>(for receipt)</span>
                  </span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={donorEmail}
                    onChange={(e) => setDonorEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="line-input"
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>
                    Phone <span className={noteClass}>(optional)</span>
                  </span>
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={donorPhone}
                    onChange={(e) => setDonorPhone(e.target.value)}
                    placeholder="(671) 555-0100"
                    className="line-input"
                  />
                </label>
              </div>
              <label className="block">
                <span className={labelClass}>
                  Message of Support <span className={noteClass}>(optional)</span>
                </span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Leave an encouraging note for the donor wall..."
                  className="line-input"
                />
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-base">
                <input
                  type="checkbox"
                  checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)}
                  className="h-5 w-5 shrink-0 accent-[color:var(--line-brand)]"
                />
                <span>Display my donation as Anonymous on the public donor wall</span>
              </label>
              {summary.tax_receipt_enabled && (
                <div className="border-l-2 border-[color:var(--line-rule-strong)] pl-4 text-sm line-muted">
                  <p className="font-semibold text-[color:var(--line-ink)]">Charitable Contribution Receipt</p>
                  <p className="mt-1">
                    No goods or services are provided in exchange for a standalone donation to{' '}
                    <span className="font-medium text-[color:var(--line-ink)]">{summary.tax_org_name || organization?.name}</span>
                    {summary.tax_org_ein ? ` (EIN: ${summary.tax_org_ein})` : ''}.
                  </p>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || effectiveAmountCents < 100 || isOffline}
              className="line-btn line-btn--brand mt-8 w-full sm:w-auto sm:min-w-[16rem]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Redirecting to Checkout...
                </>
              ) : isOffline ? (
                'Offline Donations Only'
              ) : (
                <>Donate {effectiveAmountCents >= 100 ? formatCurrency(effectiveAmountCents) : ''}</>
              )}
            </button>
          </form>

          <aside className="min-w-0 space-y-10 lg:border-l lg:border-[color:var(--line-rule-strong)] lg:pl-12">
            {hasGifts && (
              <div>
                <p className="line-label line-muted">Donations Raised</p>
                <p className="line-num mt-2 text-5xl text-[color:var(--line-brand)]">{formatCurrency(summary.total_raised_cents)}</p>
                <p className="mt-1 line-muted">
                  {summary.donor_count} {summary.donor_count === 1 ? 'supporter' : 'supporters'}
                </p>
              </div>
            )}
            {summary.recent_donations.length > 0 && (
              <div>
                <h3 className="line-heading text-2xl text-[color:var(--line-ink)]">Recent Supporters</h3>
                <ul className="mt-3 max-h-[460px] list-none overflow-y-auto border-t border-[color:var(--line-rule-strong)] p-0">
                  {summary.recent_donations.map((item) => (
                    <li key={item.id} className="border-b border-[color:var(--line-rule)] py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="m-0 truncate font-semibold">{item.display_name}</p>
                        <span className="line-num shrink-0 text-lg text-[color:var(--line-brand)]">
                          {formatCurrency(item.amount_cents)}
                        </span>
                      </div>
                      {item.message && <p className="mt-1 text-sm line-muted">&ldquo;{item.message}&rdquo;</p>}
                      {item.paid_at && <p className="mt-1 text-xs line-muted">{formatDate(item.paid_at)}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {tournament.allow_check && tournament.checks_payable_to && (
              <div>
                <h3 className="line-heading text-2xl text-[color:var(--line-ink)]">Giving by check</h3>
                <p className="mt-2 line-muted">
                  Make it payable to{' '}
                  <strong className="font-semibold text-[color:var(--line-ink)]">{tournament.checks_payable_to}</strong>.
                </p>
              </div>
            )}
            {tournament.features?.sponsor_checkout && (
              <div>
                <h3 className="line-heading text-2xl text-[color:var(--line-ink)]">Sponsoring instead?</h3>
                <p className="mt-2 line-muted">See each sponsor tier and what it includes.</p>
                <LineTextLink to={lineLinks.sponsor} className="mt-1 text-[color:var(--line-brand)]">
                  Sponsor tiers
                </LineTextLink>
              </div>
            )}
          </aside>
        </div>
      </main>

      <LineFooter
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        description={organization?.description}
        homeTo={lineLinks.hub}
        links={crestNav}
      />
    </div>
  );
}
