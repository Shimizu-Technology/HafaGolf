import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { LiabilityWaiver } from '../components/LiabilityWaiver';
import {
  Trophy,
  AlertCircle,
  Loader2,
  Calendar,
  MapPin,
  ChevronLeft,
  ChevronDown,
  Check,
  ChevronRight,
  BadgeCheck,
  CheckCircle2,
  UserPlus,
  Trash2,
  Sparkles,
  Plus,
  Minus,
} from 'lucide-react';
import { api, ApiError, Tournament, type RegistrationConflict, type RegistrationQuote, type SavedEntry, type SavedEntryState, type TournamentAddOn } from '../services/api';
import { forgetEntry, rememberEntry, rememberedEntry } from '../utils/savedEntry';
import { useOrganization } from '../components/OrganizationProvider';
import { eventDateText } from '../utils/tentativeDetails';
import { getTournamentPublicStatus } from '../utils/tournamentStatus';
import { SignedInAdminBar } from '../components/SignedInAdminBar';
import { getPublicFacingCapacitySummary, isAtCapacity, isPublicAtCapacity, publicPlacesOpen, registrationFit, waitlistPlacesOpen } from '../utils/capacity';
import { useApplyBranding } from '../utils/branding';
import { withPreservedOrgParam } from '../utils/homepageConfig';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { SaveTheDate } from '../components/themes/sites/SaveTheDate';
import { ContactLinks } from '../components/themes/sites/SiteParts';
import { brandingLogos, siteLogo } from '../components/themes/sites/siteLogo';
import { siteLinks } from '../components/themes/sites/siteLinks';
import { eventContact, orgContact, siteNav, sitePhase } from '../components/themes/sites/siteModel';
import { LineButton, LineFooter, LinePageHeader, LineTextLink } from '../components/themes/line/LinePrimitives';
import { buildEventFacts, readableFee } from '../components/themes/line/lineContent';
import { ScorecardFacts } from '../components/themes/line/Scorecard';
import { getDefaultOrgSlug } from '../utils/tenant';
import { isFeatureEnabled } from '../utils/features';
import {
  calculateEffectiveEntryFeeCents,
  calculateEmployeeSavingsCents,
  formatUsdFromCents,
  normalizeEmployeeNumber,
} from '../utils/employeePricing';
import {
  buildInitialPlayers,
  buildRegistrationPayload,
  calculateRegistrationTotalCents,
  canAddPlayer,
  canRemovePlayer,
  createEmptyPlayerDraft,
  formatEntryFeeDisplay,
  formatEntryUnitSubtitle,
  getDisplayTeamName,
  getStepNames,
  hasValidationErrors,
  normalizeTeamSize,
  validateCaptainStep,
  validateTeammatesStep,
  validateWaiverStep,
  type TeamPlayerDraft,
  type TeamRegistrationValidationErrors,
} from '../utils/teamRegistration';

// ---------------------------------------------------------------------------
// Step indicator
// ---------------------------------------------------------------------------

function StepIndicator({ stepNames, currentStep }: { stepNames: string[]; currentStep: number }) {
  return (
    <nav aria-label="Registration steps" className="st-steps">
      <ol>
        {stepNames.map((stepName, index) => {
          const stepNumber = index + 1;
          const isComplete = currentStep > stepNumber;
          return (
            <li
              key={stepName}
              data-done={isComplete || undefined}
              aria-current={currentStep === stepNumber ? 'step' : undefined}
            >
              <span>
                {isComplete ? <Check className="h-4 w-4" aria-label="Done" /> : <b>{stepNumber}</b>}
                <span>{stepName}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const CLOSED_BEFORE_SENT = 'Registration closed before this was sent. Nothing was saved or charged.';

/** The form would show the date or the price as settled. The closed page says they are tentative. */
const closedAndTentative = (event: Tournament) => !event.can_register && Boolean(event.tentative_date || event.tentative_price);

export const OrgRegistrationPage: React.FC = () => {
  const navigate = useNavigate();
  const { search: lineSearch } = useLocation();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const { organization, isLoading: orgLoading } = useOrganization();
  const orgSlug = organization?.slug || (!orgLoading ? getDefaultOrgSlug() : '');

  const [currentStep, setCurrentStep] = useState(1);
  const [mobileSummaryExpanded, setMobileSummaryExpanded] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const branding = useApplyBranding(organization, tournament);

  const [submitState, setSubmitState] = useState<'idle' | 'submitting' | 'redirecting'>('idle');
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [savedRegistration, setSavedRegistration] = useState<SavedEntry | null>(null);
  const [entryState, setEntryState] = useState<SavedEntryState>('unpaid');
  // An entry was saved in this tab, but the server couldn't be asked about it.
  const [entryUnread, setEntryUnread] = useState(false);
  const [entryNote, setEntryNote] = useState<string | null>(null);
  // Saved, but not as they agreed (only an older API does this), so they are asked before paying.
  const [savedOtherwise, setSavedOtherwise] = useState<'spot' | 'total' | null>(null);

  // The server's own total, for exactly the entry it was asked about.
  const [quote, setQuote] = useState<(RegistrationQuote & { entry: string }) | null>(null);
  // A price changed and the new list of prices couldn't be read, so the ones held here are not shown.
  const [pricesUnread, setPricesUnread] = useState(false);
  // The server turned the entry down, so what this page knew when it opened is out of date.
  const [refused, setRefused] = useState<'full' | 'closed' | null>(null);
  // After a refusal nothing can be sent until the open places have been read again.
  const [placesUnread, setPlacesUnread] = useState(false);
  const [checking, setChecking] = useState(false);
  const [placesNote, setPlacesNote] = useState<string | null>(null);

  const [players, setPlayers] = useState<TeamPlayerDraft[]>(() => buildInitialPlayers(2, false));
  const [teamName, setTeamName] = useState('');
  const [teamCategory, setTeamCategory] = useState('');
  const [errors, setErrors] = useState<TeamRegistrationValidationErrors>({ players: {} });
  const [availableAddOns, setAvailableAddOns] = useState<TournamentAddOn[]>([]);
  const [selectedAddOns, setSelectedAddOns] = useState<Record<number, number>>({});

  const teamSize = useMemo(() => normalizeTeamSize(tournament?.team_size), [tournament?.team_size]);
  const allowPartialTeams = Boolean(tournament?.allow_partial_teams);
  const configuredCategories = useMemo(
    () => (Array.isArray(tournament?.team_categories) ? tournament.team_categories : []),
    [tournament?.team_categories]
  );
  const paymentMode = tournament?.payment_mode || organization?.payment_mode || 'offline';
  const isOfflineMode = paymentMode === 'offline';
  const waiverEnabled = tournament?.waiver_enabled !== false;
  const isStripeMode = paymentMode === 'platform_collect' || paymentMode === 'client_processor';

  // A waitlisted team pays only if it gets a spot.
  const fit = !tournament ? 'field' : refused === 'closed' || placesUnread ? 'none' : registrationFit(tournament, players.length);
  const waitlisted = fit === 'waitlist';
  const nothingDueNow = isOfflineMode || fit !== 'field';

  const stepNames = useMemo(() => {
    const names = getStepNames(teamSize, waiverEnabled);
    if (nothingDueNow && names.length > 0) {
      return [...names.slice(0, -1), 'Review & Confirm'];
    }
    return names;
  }, [teamSize, nothingDueNow, waiverEnabled]);
  const totalSteps = stepNames.length;
  const isIndividual = teamSize === 1;

  // Logical step mapping (individual skips the Teammates step)
  const captainStep = 1;
  const teammatesStep = isIndividual ? -1 : 2;
  const waiverStep = waiverEnabled ? totalSteps - 1 : -1;
  const reviewStep = totalSteps;

  // Employee discount pricing state (only active when :employee_pricing feature is enabled)
  const [isEmployee, setIsEmployee] = useState(false);
  const [employeeNumberInput, setEmployeeNumberInput] = useState('');
  const [employeeValidation, setEmployeeValidation] = useState<{
    status: 'idle' | 'checking' | 'valid' | 'invalid';
    employeeNumber?: string;
    employeeEntryFeeCents?: number | null;
    message?: string;
  }>({ status: 'idle' });
  const [employeeError, setEmployeeError] = useState<string | null>(null);
  const validationReqRef = useRef(0);

  const employeePricingEnabled = isFeatureEnabled(
    tournament?.features ?? organization?.features,
    'employee_pricing',
    false
  );

  const isEmployeeValidated =
    employeePricingEnabled && isEmployee && employeeValidation.status === 'valid';

  const activeBaseFeeCents = tournament?.current_fee ?? tournament?.entry_fee ?? 0;

  const effectiveFeeCents = calculateEffectiveEntryFeeCents({
    entryFeeCents: activeBaseFeeCents,
    employeeEntryFeeCents:
      employeeValidation.employeeEntryFeeCents ?? tournament?.employee_entry_fee,
    employeePricingEnabled,
    isEmployeeValidated,
  });

  const employeeSavingsCents = calculateEmployeeSavingsCents({
    entryFeeCents: activeBaseFeeCents,
    employeeEntryFeeCents:
      employeeValidation.employeeEntryFeeCents ?? tournament?.employee_entry_fee,
    employeePricingEnabled,
    isEmployeeValidated,
  });

  const totalDueCents = calculateRegistrationTotalCents({
    entryFeeCents: activeBaseFeeCents,
    captainEffectiveFeeCents: effectiveFeeCents,
    playerCount: players.length,
    teamSize,
    capacityUnit: tournament?.capacity_unit,
  });

  const selectedAddOnItems = useMemo(() => {
    return availableAddOns
      .map((item) => ({ item, quantity: selectedAddOns[item.id] || 0 }))
      .filter((entry) => entry.quantity > 0);
  }, [availableAddOns, selectedAddOns]);

  const addOnsTotalCents = useMemo(
    () => selectedAddOnItems.reduce((sum, entry) => sum + entry.item.price_cents * entry.quantity, 0),
    [selectedAddOnItems]
  );

  const entryKey = JSON.stringify([players.length, selectedAddOnItems.map(({ item, quantity }) => [item.id, quantity]), isEmployeeValidated]);
  const activeQuote = quote?.entry === entryKey ? quote : null;
  const entryFeeTotalCents = activeQuote?.entry_fee_cents ?? (pricesUnread ? null : totalDueCents);
  const grandTotalCents = activeQuote?.total_cents ?? (pricesUnread ? null : totalDueCents + addOnsTotalCents);
  // Single prices are shown only while they add up to what the server says.
  const pricesConfirmed = !pricesUnread && (!activeQuote || (activeQuote.entry_fee_cents === totalDueCents && activeQuote.add_ons_total_cents === addOnsTotalCents));
  const totalText = grandTotalCents == null ? 'Shown before anything is saved' : formatUsdFromCents(grandTotalCents);

  const updateAddOnQuantity = (addOn: TournamentAddOn, delta: number) => {
    setSelectedAddOns((prev) => {
      const current = prev[addOn.id] || 0;
      const cap = addOn.remaining_quantity != null
        ? Math.min(addOn.max_quantity_per_order, addOn.remaining_quantity)
        : addOn.max_quantity_per_order;
      const next = Math.max(0, Math.min(cap, current + delta));
      const updated = { ...prev };
      if (next === 0) {
        delete updated[addOn.id];
      } else {
        updated[addOn.id] = next;
      }
      return updated;
    });
  };

  const handleValidateEmployeeNumber = async (rawValue?: string) => {
    if (!tournament || !employeePricingEnabled) return;
    const normalized = normalizeEmployeeNumber(rawValue ?? employeeNumberInput);
    if (!normalized) {
      validationReqRef.current += 1;
      setEmployeeValidation({ status: 'idle' });
      setEmployeeError('Please enter your employee number');
      return;
    }

    const reqId = ++validationReqRef.current;
    setEmployeeError(null);
    setEmployeeValidation({ status: 'checking' });

    try {
      const result = await api.validateEmployeeNumber(normalized, tournament.id, orgSlug);
      if (validationReqRef.current !== reqId) return;

      if (result.valid && result.available) {
        setEmployeeValidation({
          status: 'valid',
          employeeNumber: result.employee_number || normalized,
          employeeEntryFeeCents: result.employee_entry_fee_cents,
          message: 'Employee number verified',
        });
      } else {
        setEmployeeValidation({
          status: 'invalid',
          message: result.message || result.error || 'Employee number is invalid or already used',
        });
      }
    } catch (err) {
      if (validationReqRef.current !== reqId) return;
      setEmployeeValidation({
        status: 'invalid',
        message: err instanceof Error ? err.message : 'Unable to validate employee number',
      });
    }
  };

  // An answer about one event's entry must never land on another event's page.
  const pageKey = `${orgSlug}/${tournamentSlug}`;
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;

  /**
   * Asks the server about the entry saved in this tab before anything is offered for it.
   * The entry is forgotten only when the server says it doesn't exist.
   */
  const openSavedEntry = async (tournamentId: number, paymentToken: string) => {
    const askedFor = pageKey;
    try {
      const { state, registration } = await api.resumeRegistration(tournamentId, paymentToken, orgSlug);
      if (pageKeyRef.current !== askedFor) return 'left';
      setEntryUnread(false);
      setEntryState(state);
      if (state === 'cancelled') {
        setSavedRegistration(null);
        setEntryNote('The entry you saved here was cancelled. Ask the organizer if you didn’t expect that.');
      } else {
        setSavedRegistration({ ...registration, amount_due_cents: registration.payment_amount_cents ?? undefined });
      }
      return state;
    } catch (error) {
      if (pageKeyRef.current !== askedFor) return 'left';
      if (error instanceof ApiError && error.body.code === 'entry_not_found') {
        setEntryUnread(false);
        forgetEntry(orgSlug, tournamentSlug!);
        return 'missing';
      }
      setEntryUnread(true);
      // An older API has no such address and says 404 without the code.
      return error instanceof ApiError && error.status === 404 ? 'unsupported' : 'unread';
    }
  };

  const handleOpenEntryAgain = async () => {
    const paymentToken = savedRegistration?.payment_token || rememberedEntry(orgSlug, tournamentSlug!);
    if (!tournament || !paymentToken) return;
    setChecking(true);
    await openSavedEntry(tournament.id, paymentToken);
    setChecking(false);
  };

  // Back from the payment page, some browsers show this page as it was left, with nothing asked again.
  useEffect(() => {
    const paymentToken = savedRegistration?.payment_token;
    if (!tournament || !paymentToken) return;
    const cameBack = async (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      await openSavedEntry(tournament.id, paymentToken);
      setPaymentUrl(null);
      setSubmitState('idle');
    };
    window.addEventListener('pageshow', cameBack);
    return () => window.removeEventListener('pageshow', cameBack);
    // openSavedEntry only uses the event and organization in the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournament, savedRegistration]);

  useEffect(() => {
    if (orgLoading) return;
    if (!orgSlug || !tournamentSlug) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchTournament() {
      setIsLoading(true);
      setSubmitError(null);
      setSavedRegistration(null);
      setSavedOtherwise(null);
      setEntryState('unpaid');
      setEntryUnread(false);
      setEntryNote(null);
      setQuote(null);
      setPricesUnread(false);
      try {
        const data = await api.getOrganizationTournament(orgSlug, tournamentSlug!);
        if (!cancelled) {
          setTournament(data);
          setPlayers(buildInitialPlayers(data.team_size, Boolean(data.allow_partial_teams)));
          setCurrentStep(1);
          setErrors({ players: {} });
          setSelectedAddOns({});
          try {
            const addOnsRes = await api.getTournamentAddOns(data.id, false);
            if (!cancelled) {
              setAvailableAddOns((addOnsRes.add_ons || []).filter((a) => a.active && !a.sold_out));
            }
          } catch {
            if (!cancelled) setAvailableAddOns([]);
          }
          const paymentToken = cancelled ? null : rememberedEntry(orgSlug, tournamentSlug!);
          if (paymentToken) await openSavedEntry(data.id, paymentToken);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : 'Failed to load tournament';
          console.error('Failed to fetch tournament:', err);
          setSubmitError(message);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchTournament();
    return () => {
      cancelled = true;
    };
    // openSavedEntry only uses the two slugs already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgLoading, orgSlug, tournamentSlug]);

  const updatePlayer = <K extends keyof TeamPlayerDraft>(index: number, field: K, value: TeamPlayerDraft[K]) => {
    setPlayers((prev) => prev.map((player, idx) => (idx === index ? { ...player, [field]: value } : player)));
    setErrors((prev) => {
      if (!prev.players[index]) return prev;
      const nextPlayerErrors = { ...prev.players[index] };
      delete nextPlayerErrors[field as keyof typeof nextPlayerErrors];
      const nextPlayers = { ...prev.players };
      if (Object.keys(nextPlayerErrors).length === 0) {
        delete nextPlayers[index];
      } else {
        nextPlayers[index] = nextPlayerErrors;
      }
      return { ...prev, players: nextPlayers };
    });
  };

  const handleAddPlayer = () => {
    if (!canAddPlayer(players.length, teamSize, allowPartialTeams)) return;
    setPlayers((prev) => [...prev, createEmptyPlayerDraft(false)]);
  };

  const handleRemovePlayer = (index: number) => {
    if (index === 0 || !canRemovePlayer(players.length, teamSize, allowPartialTeams)) return;
    setPlayers((prev) => prev.filter((_, idx) => idx !== index));
    setErrors({ players: {} });
    setSubmitError(null);
    setPlacesNote(null);
  };

  const validateStep = (step: number): boolean => {
    let nextErrors: TeamRegistrationValidationErrors = { players: {} };

    if (step === captainStep) {
      nextErrors = validateCaptainStep(players, {
        handicapRequired: Boolean(tournament?.handicap_required),
        teamCategories: configuredCategories,
        teamCategory,
        teamSize,
      });
      if (employeePricingEnabled && isEmployee) {
        if (!employeeNumberInput.trim()) {
          setEmployeeError('Employee number is required when employee discount is selected');
          setErrors(nextErrors);
          return false;
        }
        if (employeeValidation.status !== 'valid') {
          setEmployeeError('Please verify a valid, available employee number before continuing');
          setErrors(nextErrors);
          return false;
        }
      }
      setEmployeeError(null);
    } else if (step === teammatesStep) {
      nextErrors = validateTeammatesStep(players, {
        teamSize,
        allowPartialTeams,
        handicapRequired: Boolean(tournament?.handicap_required),
        teamCategories: configuredCategories,
        teamCategory,
      });
    } else if (step === waiverStep) {
      nextErrors = validateWaiverStep(players);
    }

    setErrors(nextErrors);
    return !hasValidationErrors(nextErrors);
  };

  // "Next" with something missing goes to the first field that needs it.
  const [missed, setMissed] = useState(0);
  useEffect(() => {
    if (missed === 0) return;
    const message = document.querySelector('#content :is(p.text-red-500, p.text-red-600)');
    const field = message?.parentElement;
    field?.querySelector<HTMLElement>('input, select, textarea, button')?.focus({ preventScroll: true });
    // The label comes into view with the field, a little below the top edge.
    if (field) window.scrollTo({ top: field.getBoundingClientRect().top + window.scrollY - 24, behavior: 'instant' });
  }, [missed]);

  const handleNext = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, totalSteps));
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
      setMissed((count) => count + 1);
    }
  };

  const handleBack = () => {
    setPlacesNote(null);
    setCurrentStep((prev) => Math.max(prev - 1, 1));
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  /** Reads the event from the server, never a saved copy, and keeps every answer. Null when it can't be read. */
  const readPlacesAgain = async (): Promise<Tournament | null> => {
    const latest = await api.getOrganizationTournament(orgSlug, tournamentSlug!, { fresh: true }).catch(() => null);
    setPlacesUnread(!latest);
    if (!latest) return null;
    // The server says no to this event although there is room: it has closed.
    if (!latest.can_register && registrationFit(latest, 1) !== 'none') setRefused('closed');
    setTournament({ ...latest, can_register: !closedAndTentative(latest) });
    return latest;
  };

  const handleCheckAgain = async () => {
    setChecking(true);
    setPlacesNote(null);
    const latest = await readPlacesAgain();
    setChecking(false);
    if (!latest) {
      setPlacesNote('We still couldn’t check. Your answers are safe here. Try again in a moment.');
      return;
    }
    setSubmitError(closedAndTentative(latest) ? CLOSED_BEFORE_SENT : null);
    if (latest.can_register && registrationFit(latest, players.length) === 'field') {
      setPlacesNote(players.length === 1 ? 'There is a place for you now.' : 'There is room for your team now.');
    }
  };

  /** Nothing was saved: what the golfer agreed to is no longer what would happen. Show what would, and let them choose. */
  const showConflict = async (conflict: RegistrationConflict) => {
    const shownTotal = grandTotalCents;
    const latest = await api.getOrganizationTournament(orgSlug, tournamentSlug!, { fresh: true }).catch(() => null);
    setTournament((current) => ({ ...(latest ?? current!), can_register: !(latest && closedAndTentative(latest)), capacity_summary: conflict.capacity_summary }));
    const addOns = availableAddOns.length > 0 ? await api.getTournamentAddOns(tournament!.id, false).catch(() => null) : { add_ons: [] };
    if (addOns) setAvailableAddOns(addOns.add_ons.filter((item) => item.active && !item.sold_out));
    // The event was just read again, so its employee rate is newer than the one from checking the number.
    if (latest) setEmployeeValidation((current) => ({ ...current, employeeEntryFeeCents: undefined }));
    setPricesUnread(!latest || !addOns);
    setQuote({ ...conflict.quote, entry: entryKey });
    if (latest && closedAndTentative(latest)) setSubmitError(CLOSED_BEFORE_SENT);
    const total = conflict.quote.total_cents !== shownTotal ? ` The total is now ${formatUsdFromCents(conflict.quote.total_cents)}.` : '';
    setPlacesNote({
      spot_available: `A spot has opened, so this is no longer a waitlist entry.${total} Nothing is saved or charged yet. Check the details, then send it if you want the spot.`,
      waitlist_only: `The open places have just been taken.${total} Nothing is saved or charged. You can join the waitlist instead.`,
      total_changed: `The price changed while this page was open.${total} Nothing is saved or charged yet. Send it again if you agree.`,
    }[conflict.code]);
    setSubmitState('idle');
  };

  const handleSubmit = async () => {
    if (!tournament) return;

    setSubmitState('submitting');
    setSubmitError(null);
    setPlacesNote(null);

    // Sending a waitlist entry while a place is open could book it, so look once more before sending.
    // The API checks this too, but an older one still running does not.
    if (waitlisted && !savedRegistration) {
      const latest = await api.getOrganizationTournament(orgSlug, tournamentSlug!, { fresh: true }).catch(() => null);
      if (!latest) {
        setPlacesNote('We couldn’t check whether a spot has opened, so nothing was sent. Your answers are still here. Try again in a moment.');
        setSubmitState('idle');
        return;
      }
      if (latest.can_register && registrationFit(latest, players.length) === 'field') {
        setTournament(latest);
        setPlacesNote('A spot has opened, so this is no longer a waitlist entry. Nothing is saved or charged yet. Check the details, then send it if you want the spot.');
        setSubmitState('idle');
        return;
      }
    }

    let saved = Boolean(savedRegistration);
    let registration = savedRegistration;

    try {
      const paymentType = isOfflineMode ? 'pay_on_day' : isStripeMode ? 'stripe' : 'swipe_simple';

      const payload = buildRegistrationPayload(
        {
          players,
          teamName,
          teamCategory,
        },
        {
          paymentType,
          waiverEnabled,
          organizationSlug: orgSlug,
          isEmployee: isEmployeeValidated,
          employeeNumber: isEmployeeValidated ? employeeValidation.employeeNumber : undefined,
          addOns: selectedAddOnItems.map((entry) => ({
            add_on_id: entry.item.id,
            quantity: entry.quantity,
          })),
          entryFor: waitlisted ? 'waitlist' : 'field',
          // A total nobody was shown can't be agreed to: the API answers with the real one and saves nothing.
          expectedTotalCents: grandTotalCents ?? -1,
        }
      );

      if (!registration) {
        const result = await api.createRegistration(tournament.id, payload);
        registration = { ...result.registration, amount_due_cents: result.amount_due_cents };
        saved = true;
        setSavedRegistration(registration);
        setEntryState('unpaid');
        setEntryNote(null);
        if (registration.payment_token && !isOfflineMode && registration.registration_status !== 'waitlist') {
          rememberEntry(orgSlug, tournamentSlug!, registration.payment_token);
          const otherwise = waitlisted ? 'spot' : registration.payment_amount_cents != null && registration.payment_amount_cents !== grandTotalCents ? 'total' : null;
          if (otherwise) {
            setSavedOtherwise(otherwise);
            setSubmitState('idle');
            window.scrollTo({ top: 0, behavior: 'instant' });
            return;
          }
        }
      }
      const isWaitlisted = registration.registration_status === 'waitlist';

      const golferCompat = {
        id: registration.id,
        name: registration.contact_name || players[0]?.name || '',
        email: registration.contact_email || players[0]?.email || '',
        phone: registration.contact_phone || players[0]?.phone || '',
        partner_name: players[1]?.name || null,
        team_name: registration.display_team_name,
        registration_status: registration.registration_status,
        payment_token: registration.payment_token,
      };

      if (isWaitlisted) {
        navigate(`/${tournamentSlug}/success`, {
          state: {
            golfer: golferCompat,
            registration,
            tournament,
            waitlisted: true,
          },
        });
        return;
      }

      if (isOfflineMode) {
        navigate(`/${tournamentSlug}/success`, {
          state: {
            golfer: golferCompat,
            registration,
            tournament,
            paymentPending: true,
          },
        });
        return;
      }

      if (!registration.payment_token) {
        throw new Error('Registration saved, but payment link could not be initialized. Please contact the organizer.');
      }

      const nothingToPay = () => navigate(`/${tournamentSlug}/success`, {
        state: { golfer: golferCompat, registration, tournament, nothingToPay: true },
      });

      if (isStripeMode) {
        const checkoutResponse = await api.createCheckoutSession(registration.payment_token, registration.amount_due_cents);
        if (checkoutResponse.settled) {
          nothingToPay();
          return;
        }
        if (checkoutResponse.checkout_url) {
          setSubmitState('redirecting');
          setPaymentUrl(checkoutResponse.checkout_url);
          window.location.href = checkoutResponse.checkout_url;
        } else {
          navigate(`/${tournamentSlug}/success`, {
            state: {
              golfer: golferCompat,
              registration,
              tournament,
              paymentPending: true,
            },
          });
        }
        return;
      }

      const checkoutResponse = await api.createSwipeSimpleCheckout(registration.payment_token, registration.amount_due_cents);

      if (checkoutResponse.settled) {
        nothingToPay();
      } else if (checkoutResponse.redirect_url) {
        setSubmitState('redirecting');
        setPaymentUrl(checkoutResponse.redirect_url);
        window.location.href = checkoutResponse.redirect_url;
      } else {
        navigate(`/${tournamentSlug}/success`, {
          state: {
            golfer: golferCompat,
            registration,
            tournament,
            swipeSimpleRedirect: true,
          },
        });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Registration failed. Please try again.';
      if (!saved && error instanceof ApiError && error.status === 409 && error.body.quote) {
        await showConflict(error.body as unknown as RegistrationConflict);
        return;
      }
      if (saved && registration?.payment_token) {
        // The entry may have been paid, repriced, moved or cancelled since this page last asked.
        const state = await openSavedEntry(tournament.id, registration.payment_token);
        // An older API can't say, so what this page already knows stands.
        if (state === 'unsupported') setEntryUnread(false);
        if (state === 'unsupported' && /already (been )?paid/i.test(message)) setEntryState('paid');
        const repriced = error instanceof ApiError && error.body.code === 'total_changed';
        setSubmitError(
          state === 'unpaid' && repriced ? 'The amount for this entry has changed, so nothing was charged. The amount below is the new one. Pay it only if you agree.'
            : state === 'unpaid' || state === 'missing' || state === 'unsupported' ? message : null
        );
        setSubmitState('idle');
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      const reason = saved ? null : /at capacity|waitlist is currently full/i.test(message) ? 'full' : /registration is currently closed/i.test(message) ? 'closed' : null;
      if (reason) {
        // Everything typed stays; only the numbers this page offers from are read again.
        setRefused(reason);
        await readPlacesAgain();
        setSubmitError(reason === 'full'
          ? 'There isn’t room for this entry right now. Nothing was saved or charged, and your answers are still here.'
          : CLOSED_BEFORE_SENT);
      } else {
        setSubmitError(message);
      }
      setSubmitState('idle');
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // On phones the summary is one line (event and fee) until it is opened, so the form comes first.
  useEffect(() => {
    setMobileSummaryExpanded(false);
  }, [currentStep]);

  const inputClass =
    'line-input';

  if (orgLoading || isLoading) return <PublicMessage loading title="Loading registration" />;

  if (!tournament) {
    return (
      <PublicMessage title="Tournament Not Found" action={{ label: 'Back to tournaments', to: withPreservedOrgParam('/', lineSearch) }}>
        {submitError || 'The tournament you are looking for does not exist.'}
      </PublicMessage>
    );
  }

  const totalAtCapacity = isAtCapacity(tournament);
  const publicFull = isPublicAtCapacity(tournament);
  const anyAtCapacity = totalAtCapacity || publicFull;
  // Some spots may be open, only not enough for everyone on this team.
  const spotsLeft = publicPlacesOpen(tournament);
  const waitlistReason = !anyAtCapacity && spotsLeft != null && players.length > 1
    ? `Only ${spotsLeft} ${spotsLeft === 1 ? 'spot is' : 'spots are'} open, so a team of ${players.length} joins the waitlist.` : null;
  const ask = eventContact(tournament, organization);
  const waitlistLeft = waitlistPlacesOpen(tournament);
  const mostThatFit = Math.max(spotsLeft ?? 0, waitlistLeft ?? 0);
  // Only a team that may play short, in a field counted by players, can get in by being smaller.
  const canShrink = refused !== 'closed' && !placesUnread && allowPartialTeams && (tournament.capacity_summary?.capacity_unit ?? tournament.capacity_unit) !== 'teams' && mostThatFit > 0 && mostThatFit < players.length;
  const smaller = [
    spotsLeft ? `sign up ${spotsLeft} ${spotsLeft === 1 ? 'player' : 'players'}` : null,
    waitlistLeft && waitlistLeft > (spotsLeft ?? 0) ? `put ${waitlistLeft} on the waitlist` : null,
  ].filter(Boolean).join(', or ');
  const noFitReason = refused === 'closed' ? 'Registration is closed.' : placesUnread ? 'We couldn’t check how many places are open.' : [
    spotsLeft ? `Only ${spotsLeft} ${spotsLeft === 1 ? 'place is' : 'places are'} open, and your team has ${players.length} players.` : 'No places are open.',
    tournament.waitlist_enabled ? (waitlistLeft ? `The waitlist has room for ${waitlistLeft} more.` : 'The waitlist is full.') : null,
  ].filter(Boolean).join(' ');
  const noFit = (
    <div role="status" data-testid="registration-no-fit" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">
      <p className="font-semibold">{noFitReason}</p>
      <p className="mt-1">
        {placesUnread && refused !== 'closed' ? 'Check again before you send this entry, or ask the organizer.' : canShrink ? `You can ${smaller} instead. Or ask the organizer.` : 'Ask the organizer what they can do.'}
        <span className="block"><ContactLinks contact={ask} /></span>
      </p>
      {refused === 'full' && (
        <button type="button" onClick={handleCheckAgain} disabled={checking} className="line-btn line-btn--brand mt-4 w-full sm:w-auto">
          {checking ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking...</> : 'Check again'}
        </button>
      )}
    </div>
  );
  const lineLinks = siteLinks(orgSlug, tournament.slug, lineSearch);
  const logos = brandingLogos(branding);
  const { url: lineLogoUrl, plate: lineLogoOnPlate } = siteLogo(branding.themePackId, logos.logoUrl, logos.reversedLogoUrl);
  const lineOrgName = organization?.name || tournament.name;

  // Someone with a saved entry can still open it after the field has filled up or registration has closed.
  if (!tournament.can_register && !savedRegistration && !entryUnread) {
    const publicOnlyFull = publicFull && !totalAtCapacity;
    const tournamentStatus = getTournamentPublicStatus(tournament);
    const isPreOpen = tournamentStatus.isPreOpen;
    const phase = sitePhase(tournament);
    const title =
      anyAtCapacity && !tournament.waitlist_enabled
        ? publicOnlyFull
          ? 'Public Registration Full'
          : 'Event Full'
        : isPreOpen
          ? tournamentStatus.label
          : 'Registration Closed';
    const subtitle =
      anyAtCapacity && !tournament.waitlist_enabled
        ? publicOnlyFull
          ? `Public registration for ${tournament.name} is full because sponsor-reserved slots are held separately.`
          : `${tournament.name} has reached maximum capacity.`
        : isPreOpen
          ? tournament.features?.sponsor_checkout || tournament.features?.donations
            ? 'Players have nothing to fill in or pay yet.'
            : 'Nothing to fill in or pay today.'
          : phase === 'finished'
            ? `${tournament.name} has been played.`
            : phase === 'live'
              ? `${tournament.name} is being played today.`
              : `Registration for ${tournament.name} is closed.`;
    const played = phase === 'live' || phase === 'finished';
    const sponsorOn = Boolean(tournament.features?.sponsor_checkout) && !played;
    const donateOn = Boolean(tournament.features?.donations);
    const methods: string[] = [];
    if (!isOfflineMode && tournament.allow_card) methods.push('card online');
    if (tournament.allow_cash) methods.push('cash on tournament day');
    if (tournament.allow_check) {
      methods.push(tournament.checks_payable_to ? `check payable to ${tournament.checks_payable_to}` : 'check');
    }
    const methodText =
      methods.length > 1 ? `${methods.slice(0, -1).join(', ')}, or ${methods[methods.length - 1]}` : methods[0];
    return (
      <div data-line-skin={branding.themePack.line?.skin} className="line-root st-root" data-theme-pack={branding.themePackId} data-line-page="register">
        <SignedInAdminBar />
        <LinePageHeader
          orgName={lineOrgName}
          logoUrl={lineLogoUrl}
          logoOnPlate={lineLogoOnPlate}
          homeTo={lineLinks.hub}
          links={siteNav(tournament, lineLinks)}
          backTo={lineLinks.event}
          backLabel={tournament.name}
          eyebrow="Player registration"
          title={title}
          subtitle={subtitle}
        >
          {/* On the day and after, the board comes first; the figures are on the event page. */}
          {!played && <ScorecardFacts facts={buildEventFacts(tournament)} className="mt-8" />}
        </LinePageHeader>
        <main id="content" tabIndex={-1} className="line-on-paper st-in py-12 sm:py-16">
          {entryNote && <p role="status" className="mb-8 text-lg">{entryNote}</p>}
          {submitError && <p role="status" className="mb-8 text-lg">{submitError}</p>}
          {played && Boolean(tournament.features?.live_scoring) && (
            <div className="mb-10"><LineButton to={lineLinks.leaderboard} variant="brand">{phase === 'finished' ? 'See the results' : 'Live leaderboard'}</LineButton></div>
          )}
          {!sponsorOn && !donateOn && (
            <div className={`flex flex-wrap gap-4 ${isPreOpen ? 'mb-12' : ''}`}>
              <LineButton to={lineLinks.event} variant="brand">See the event details</LineButton>
              {tournament.raffle_enabled && (
                <LineTextLink to={withPreservedOrgParam(`/${tournament.slug}/raffle`, lineSearch)}>View raffle</LineTextLink>
              )}
            </div>
          )}
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
            {isPreOpen && (isOfflineMode || methodText) && (
              <div className="border-t-2 border-[color:var(--line-brand)] pt-4">
                <h2 className="line-heading text-3xl text-[color:var(--line-brand)]">When it opens</h2>
                <p className="mt-3 text-lg">
                  {readableFee(tournament)}{isOfflineMode ? '. Pay on tournament day.' : `, paid by ${methodText}.`}
                </p>
                {tournament.team_size && tournament.team_size > 1 && !tournament.allow_partial_teams && (
                  <p className="mt-2 line-muted">Register your whole team of {tournament.team_size} together.</p>
                )}
              </div>
            )}
            {(sponsorOn || donateOn) && (
              <div className="border-t-2 border-[color:var(--line-brand)] pt-4">
                <h2 className="line-heading text-3xl text-[color:var(--line-brand)]">Help now</h2>
                <p className="mt-3 text-lg">
                  {sponsorOn && donateOn
                    ? 'Sponsorships and donations are open now.'
                    : sponsorOn
                      ? 'Sponsorships are open now.'
                      : 'Donations are open now.'}
                </p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                  {sponsorOn && (
                    <LineButton to={lineLinks.sponsor} variant="brand">
                      Become a sponsor
                    </LineButton>
                  )}
                  {donateOn && !sponsorOn && <LineButton to={lineLinks.donate} variant={played && tournament.features?.live_scoring ? 'ghost' : 'brand'}>Donate</LineButton>}
                  {donateOn && sponsorOn && (
                    <LineTextLink to={lineLinks.donate} className="justify-center text-[color:var(--line-brand)] sm:justify-start">
                      Donate
                    </LineTextLink>
                  )}
                </div>
              </div>
            )}
          </div>
          {/* The day is still ahead, so it can go in a calendar or to a partner. */}
          {!played && <div className="mt-10"><SaveTheDate tournament={tournament} eventPath={lineLinks.event} quiet /></div>}
          {(ask.name || ask.email || ask.phone) && (
            <p className="mt-10 border-t border-[color:var(--line-rule-strong)] pt-4 text-lg">
              Questions? Contact {ask.name}{ask.name && (ask.email || ask.phone) && ', '}<ContactLinks contact={ask} />
            </p>
          )}
        </main>
        <LineFooter
          orgName={lineOrgName}
          logoUrl={lineLogoUrl}
          logoOnPlate={lineLogoOnPlate}
          homeTo={lineLinks.hub}
          links={siteNav(tournament, lineLinks)}
          contact={orgContact(organization)}
        />
      </div>
    );
  }

  const capacitySummary = getPublicFacingCapacitySummary(tournament);
  const displayTeamName = getDisplayTeamName(teamName, players);
  // The server's figure wins when the event's own fee could not be read again after it changed.
  const feeText = pricesConfirmed ? formatEntryFeeDisplay(tournament) : entryFeeTotalCents == null ? 'Shown before anything is saved' : formatUsdFromCents(entryFeeTotalCents);
  const captain = players[0];
  // Once the server has the entry, what is typed here no longer changes it, so only paying is left.
  const entry = savedRegistration;
  const entryPaid = entryState === 'paid';
  const entryPlayers = entry?.team_members?.length ? [...entry.team_members].sort((a, b) => a.position - b.position).map((member) => member.name) : players.map((player) => player.name);
  // The price it was saved at, add-ons included, which is what checkout charges. An older API works out
  // an entry with add-ons again when it is paid, so then only the payment page knows the total.
  const entryAmountCents = entry?.amount_due_cents ?? (isStripeMode && selectedAddOnItems.length > 0 ? null : entry?.payment_amount_cents);
  const entryAmount = entryAmountCents == null ? null : formatUsdFromCents(entryAmountCents);
  const [entryTitle, entryLine] = {
    paid: ['This entry is already paid', 'There is nothing more to pay.'],
    waitlist: ['This entry is on the waitlist', 'There is nothing to pay now. You pay only if a spot opens for you.'],
    closed: ['This entry can’t be paid here', 'Ask the organizer about it.'],
    checking: ['We’re checking this payment', 'You started paying for this entry, and it isn’t confirmed yet. Don’t pay again.'],
    unpaid: savedOtherwise === 'spot' && !paymentUrl ? [`A spot opened, so ${entryPlayers.length === 1 ? 'you’re' : 'your team is'} in`, 'You asked for the waitlist, and a spot opened before this was sent. Nothing has been charged.']
      : savedOtherwise === 'total' && !paymentUrl ? ['Your entry is saved at a new price', 'The price changed before this was sent. Nothing has been charged.']
      : ['Your entry is saved', paymentUrl ? 'If you’ve already paid, don’t pay again.' : 'All that’s left is to pay for it.'],
    cancelled: ['', ''],
  }[entryState];
  // A full team that can't get in has no reason to fill in the form. After a refusal it stays, with what was typed.
  const formless = fit === 'none' && !canShrink && !refused;

  return (
    <div data-line-skin={branding.themePack.line.skin} data-line-page="register" className="line-root st-root st-form" data-theme-pack={branding.themePackId} data-static-flow>
      <SignedInAdminBar />
          <LinePageHeader
            orgName={lineOrgName}
            logoUrl={lineLogoUrl}
          logoOnPlate={lineLogoOnPlate}
            homeTo={lineLinks.hub}
            links={siteNav(tournament, lineLinks)}
            backTo={lineLinks.event}
            backLabel={tournament.name}
            eyebrow={[eventDateText(tournament) || null, tournament.location_name]
              .filter(Boolean)
              .join(' · ') || undefined}
            title="Register"
            subtitle={
              isIndividual
                ? 'Individual (1 player)'
                : allowPartialTeams
                  ? `Teams up to ${teamSize} players`
                  : `${teamSize}-player teams`
            }
          />
      {waitlisted && !savedRegistration && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="st-in py-3">
            <p className="text-sm text-amber-800 font-medium text-center">
              {waitlistReason
                ? `${waitlistReason} You will be notified if enough spots open up.`
                : 'This event is at capacity. You will be placed on the waitlist and notified if a spot opens up.'}
            </p>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TWO-COLUMN LAYOUT                                                 */}
      {/* ================================================================= */}
      <div id="content" tabIndex={-1} className="st-in py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* LEFT — Form */}
          <div className="lg:col-span-2 order-last lg:order-first">
            {!entry && !entryUnread && !formless && <StepIndicator stepNames={stepNames} currentStep={currentStep} />}

            {entryNote && !entry && !entryUnread && (
              <p role="status" className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">{entryNote}</p>
            )}

            {submitError && !entryPaid && (
              <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-sm mb-6">
                {submitError}
              </div>
            )}

            {entryUnread && (
              <div className="st-panel" data-testid="registration-unread">
                <div className="st-panel-head mb-6">
                  <h2>We couldn’t open your entry</h2>
                  <p className="text-sm text-neutral-500">You saved an entry here, and we can’t check it right now. Check again before you pay or sign up again.</p>
                </div>
                <p className="text-base text-neutral-700">Or ask the organizer.<span className="block"><ContactLinks contact={ask} /></span></p>
                <button type="button" onClick={handleOpenEntryAgain} disabled={checking} className="line-btn line-btn--brand mt-6 w-full sm:w-auto">
                  {checking ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking...</> : 'Check again'}
                </button>
              </div>
            )}

            {entry && !entryUnread && (
              <div className="st-panel" data-testid="registration-saved">
                <div className="st-panel-head mb-6">
                  <h2>{entryTitle}</h2>
                  <p className="text-sm text-neutral-500">{entryLine}</p>
                </div>
                <div className="space-y-4">
                  <div className="p-4 bg-neutral-100 rounded-2xl">
                    <p className="text-sm text-neutral-600">{entryPlayers.length === 1 ? 'Player' : 'Players'}</p>
                    <ul className="mt-1 font-medium text-neutral-900">
                      {entryPlayers.map((name, index) => <li key={index}>{name}</li>)}
                    </ul>
                    {entry.add_ons_summary && <p className="mt-2 text-base text-neutral-700">{entry.add_ons_summary}</p>}
                  </div>
                  {entryState === 'unpaid' && (entryAmount ? (
                    <div className="p-4 bg-neutral-100 rounded-2xl flex justify-between items-baseline">
                      <span className="text-sm font-medium text-neutral-700">Amount to pay</span>
                      <span className="text-xl font-bold text-neutral-900">{entryAmount}</span>
                    </div>
                  ) : (
                    <p className="p-4 bg-neutral-100 rounded-2xl text-base text-neutral-900">You’ll see the exact total before you pay.</p>
                  ))}
                  <p className="text-base text-neutral-700">
                    {entryState === 'checking' ? 'If you didn’t finish paying, or this doesn’t change, ask the organizer.' : entryState === 'unpaid' ? 'The players can’t be changed here now. To change them, or to give up the spot, ask the organizer before you pay.' : 'To change the players, ask the organizer.'}
                    <span className="block"><ContactLinks contact={ask} /></span>
                  </p>
                  {entry.payment_token && entryState === 'unpaid' && (
                    <p className="text-base text-neutral-700">Pay from this tab. If you close it before you pay, you’ll have to ask the organizer how to pay.</p>
                  )}
                </div>
                {entry.payment_token && entryState === 'unpaid' && (
                  <button type="button" onClick={handleSubmit} disabled={submitState !== 'idle'} className="line-btn line-btn--brand mt-6 w-full sm:w-auto">
                    {submitState === 'idle' ? <>{entryAmount ? `Pay ${entryAmount}` : 'Pay for this entry'}<ChevronRight className="w-4 h-4" /></> : <><Loader2 className="h-4 w-4 animate-spin" /> Opening the payment page...</>}
                  </button>
                )}
                {entryState === 'checking' && (
                  <button type="button" onClick={handleOpenEntryAgain} disabled={checking} className="line-btn line-btn--brand mt-6 w-full sm:w-auto">
                    {checking ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking...</> : 'Check again'}
                  </button>
                )}
                {entryState !== 'unpaid' && entryState !== 'checking' && Boolean(tournament.can_register) && (
                  <button type="button" onClick={() => { forgetEntry(orgSlug, tournamentSlug!); window.location.reload(); }} className="line-btn line-btn--ghost mt-6 w-full sm:w-auto">{isIndividual ? 'Sign up another player' : 'Sign up another team'}</button>
                )}
                {submitState === 'redirecting' && paymentUrl && (
                  <p className="mt-4 text-base text-neutral-700">
                    If it doesn’t open by itself: <a href={paymentUrl} className="line-inline-link">go to the payment page</a>
                  </p>
                )}
              </div>
            )}
            {!entry && !entryUnread && formless && (
              <>
                {noFit}
                <div className="mt-6"><LineButton to={lineLinks.event} variant="brand">See the event details</LineButton></div>
              </>
            )}

            {!entry && !entryUnread && !formless && <>
            <div>
              {/* ---- STEP 1: Player 1 / Team Captain ---- */}
              {currentStep === captainStep && captain && (
                <div key="step-captain">
                  <div className="st-panel">
                    <div className="st-panel-head mb-6">
                      <h2>
                        {isIndividual ? 'Player Information' : 'Team Captain (Player 1)'}
                      </h2>
                      <p className="text-sm text-neutral-500">
                        {isIndividual ? 'Your registration contact details' : 'Primary contact for the team'}
                      </p>
                    </div>
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="captain-name" className="block text-sm font-medium text-neutral-700 mb-1.5">
                          Full Name *
                        </label>
                        <input
                          id="captain-name"
                          name="captainName"
                          autoComplete="name"
                          value={captain.name}
                          onChange={(e) => updatePlayer(0, 'name', e.target.value)}
                          placeholder="John Smith"
                          className={inputClass}
                        />
                        {errors.players[0]?.name && (
                          <p className="text-red-500 text-xs mt-1">{errors.players[0].name}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="captain-email" className="block text-sm font-medium text-neutral-700 mb-1.5">
                          Email Address *
                        </label>
                        <input
                          id="captain-email"
                          name="captainEmail"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          value={captain.email}
                          onChange={(e) => updatePlayer(0, 'email', e.target.value)}
                          placeholder="john@example.com"
                          className={inputClass}
                        />
                        {errors.players[0]?.email && (
                          <p className="text-red-500 text-xs mt-1">{errors.players[0].email}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="captain-phone" className="block text-sm font-medium text-neutral-700 mb-1.5">
                          Phone Number *
                        </label>
                        <input
                          id="captain-phone"
                          name="captainPhone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={captain.phone}
                          onChange={(e) => updatePlayer(0, 'phone', e.target.value)}
                          placeholder="671-555-0123"
                          className={inputClass}
                        />
                        {errors.players[0]?.phone && (
                          <p className="text-red-500 text-xs mt-1">{errors.players[0].phone}</p>
                        )}
                      </div>

                      {employeePricingEnabled && (
                        <div className="mt-2 rounded-2xl border border-brand-200 bg-brand-50/40 p-4 space-y-3">
                          <label className="flex items-start gap-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isEmployee}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                validationReqRef.current += 1;
                                setIsEmployee(checked);
                                setEmployeeError(null);
                                if (!checked) {
                                  setEmployeeNumberInput('');
                                  setEmployeeValidation({ status: 'idle' });
                                }
                              }}
                              className="mt-0.5 h-5 w-5 rounded border-neutral-300 accent-brand-600"
                            />
                            <div>
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-900">
                                <BadgeCheck className="h-4 w-4 text-brand-600" />
                                Apply Employee Discount
                              </span>
                              <p className="text-xs text-neutral-600 mt-0.5">
                                {typeof tournament.employee_entry_fee === 'number' && !pricesUnread
                                  ? `Eligible employees pay ${formatUsdFromCents(tournament.employee_entry_fee)} instead of ${formatUsdFromCents(tournament.entry_fee || 0)}.`
                                  : 'Enter your assigned employee number to apply discounted pricing.'}
                              </p>
                            </div>
                          </label>

                          {isEmployee && (
                            <div className="space-y-2 pt-1">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={employeeNumberInput}
                                  onChange={(e) => {
                                    validationReqRef.current += 1;
                                    setEmployeeNumberInput(e.target.value);
                                    setEmployeeError(null);
                                    if (employeeValidation.status !== 'idle') {
                                      setEmployeeValidation({ status: 'idle' });
                                    }
                                  }}
                                  onBlur={() => {
                                    if (employeeNumberInput.trim() && employeeValidation.status === 'idle') {
                                      handleValidateEmployeeNumber(employeeNumberInput);
                                    }
                                  }}
                                  placeholder="Enter employee number"
                                  className={`${inputClass} bg-white font-mono uppercase`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleValidateEmployeeNumber()}
                                  disabled={employeeValidation.status === 'checking' || !employeeNumberInput.trim()}
                                  className="shrink-0 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 min-h-[44px]"
                                >
                                  {employeeValidation.status === 'checking' ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    'Verify'
                                  )}
                                </button>
                              </div>

                              {employeeValidation.status === 'valid' && (
                                <div className="flex items-center gap-2 rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-xs text-green-800">
                                  <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                                  <span>
                                    {employeeValidation.message}
                                    {employeeSavingsCents > 0 && pricesConfirmed && ` — saving ${formatUsdFromCents(employeeSavingsCents)}`}
                                  </span>
                                </div>
                              )}

                              {employeeValidation.status === 'invalid' && (
                                <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                                  <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
                                  <span>{employeeValidation.message}</span>
                                </div>
                              )}

                              {employeeError && (
                                <p className="text-xs text-red-600">{employeeError}</p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="captain-tshirt" className="block text-sm font-medium text-neutral-700 mb-1.5">
                            Shirt Size (optional)
                          </label>
                          <select
                            id="captain-tshirt"
                            value={captain.tshirt_size}
                            onChange={(e) => updatePlayer(0, 'tshirt_size', e.target.value)}
                            className={`${inputClass} bg-white`}
                          >
                            <option value="">Select size…</option>
                            <option value="S">S</option>
                            <option value="M">M</option>
                            <option value="L">L</option>
                            <option value="XL">XL</option>
                            <option value="2XL">2XL</option>
                            <option value="3XL">3XL</option>
                          </select>
                        </div>
                        {tournament.handicap_required && (
                          <div>
                            <label htmlFor="captain-handicap" className="block text-sm font-medium text-neutral-700 mb-1.5">
                              Handicap *
                            </label>
                            <input
                              id="captain-handicap"
                              type="number"
                              min={-10}
                              max={54}
                              step="0.1"
                              value={captain.handicap}
                              onChange={(e) => updatePlayer(0, 'handicap', e.target.value)}
                              placeholder="e.g., 14.2"
                              className={inputClass}
                            />
                            {errors.players[0]?.handicap && (
                              <p className="text-red-500 text-xs mt-1">{errors.players[0].handicap}</p>
                            )}
                          </div>
                        )}
                      </div>

                      {isIndividual && configuredCategories.length > 0 && (
                        <div>
                          <label htmlFor="individual-category" className="block text-sm font-medium text-neutral-700 mb-1.5">
                            Division / Category <span className="text-red-500">*</span>
                          </label>
                          <select
                            id="individual-category"
                            value={teamCategory}
                            onChange={(e) => {
                              setTeamCategory(e.target.value);
                              setErrors((prev) => ({ ...prev, teamCategory: undefined }));
                            }}
                            className={`${inputClass} bg-white ${errors.teamCategory ? 'border-red-400 ring-2 ring-red-100' : ''}`}
                          >
                            <option value="">Select…</option>
                            {configuredCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          {errors.teamCategory && <p className="text-xs text-red-500 mt-1">{errors.teamCategory}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ---- STEP 2: Teammates (for 2-player pairs or 4-player foursomes) ---- */}
              {currentStep === teammatesStep && !isIndividual && (
                <div key="step-teammates" className="space-y-4">
                  <div className="st-panel">
                    <div className="flex items-start justify-between gap-4 mb-6">
                      <div className="st-panel-head">
                        <h2>
                          {teamSize === 2 ? 'Playing Partner (Player 2)' : `Teammates (Players 2–${teamSize})`}
                        </h2>
                        <p className="text-sm text-neutral-500">
                          {allowPartialTeams
                            ? `Register ${players.length} of up to ${teamSize} players — partial teams are welcome.`
                            : teamSize === 2
                              ? 'Your teammate'
                              : `Enter all ${teamSize - 1} teammates for your foursome`}
                        </p>
                      </div>

                      {canAddPlayer(players.length, teamSize, allowPartialTeams) && (
                        <button
                          type="button"
                          onClick={handleAddPlayer}
                          className="inline-flex items-center gap-1.5 rounded-full border border-brand-600 px-4 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 transition-colors shrink-0"
                        >
                          <UserPlus className="w-4 h-4" />
                          Add Player
                        </button>
                      )}
                    </div>

                    {players.length === 1 && allowPartialTeams && (
                      <div className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50 p-5 text-center mb-6">
                        <p className="text-sm text-neutral-600">
                          Registering as a solo player for now. You can add teammates up to {teamSize} players or
                          continue as a partial team.
                        </p>
                      </div>
                    )}

                    <div className="space-y-6">
                      {players.slice(1).map((player, sliceIdx) => {
                        const playerIdx = sliceIdx + 1;
                        const playerErrors = errors.players[playerIdx] || {};
                        return (
                          <div
                            key={playerIdx}
                            className="rounded-2xl border border-neutral-200 bg-neutral-50/60 p-4 sm:p-5 space-y-4"
                          >
                            <div className="flex items-center justify-between">
                              <h3 className="text-sm font-semibold text-neutral-900">
                                {teamSize === 2 ? 'Playing Partner (Player 2)' : `Player ${playerIdx + 1}`}
                              </h3>
                              {canRemovePlayer(players.length, teamSize, allowPartialTeams) && (
                                <button
                                  type="button"
                                  onClick={() => handleRemovePlayer(playerIdx)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Remove
                                </button>
                              )}
                            </div>

                            <div>
                              <label htmlFor={`player-${playerIdx}-name`} className="block text-sm font-medium text-neutral-700 mb-1.5">
                                Full Name *
                              </label>
                              <input
                                id={`player-${playerIdx}-name`}
                                autoComplete={`section-player-${playerIdx + 1} name`}
                                value={player.name}
                                onChange={(e) => updatePlayer(playerIdx, 'name', e.target.value)}
                                placeholder={`Player ${playerIdx + 1} full name`}
                                className={`${inputClass} bg-white`}
                              />
                              {playerErrors.name && <p className="text-red-500 text-xs mt-1">{playerErrors.name}</p>}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label htmlFor={`player-${playerIdx}-email`} className="block text-sm font-medium text-neutral-700 mb-1.5">
                                  Email Address (optional)
                                </label>
                                <input
                                  id={`player-${playerIdx}-email`}
                                  type="email"
                                  inputMode="email"
                                  autoComplete={`section-player-${playerIdx + 1} email`}
                                  value={player.email}
                                  onChange={(e) => updatePlayer(playerIdx, 'email', e.target.value)}
                                  placeholder="player@example.com"
                                  className={`${inputClass} bg-white`}
                                />
                                {playerErrors.email && (
                                  <p className="text-red-500 text-xs mt-1">{playerErrors.email}</p>
                                )}
                              </div>
                              <div>
                                <label htmlFor={`player-${playerIdx}-phone`} className="block text-sm font-medium text-neutral-700 mb-1.5">
                                  Phone Number (optional)
                                </label>
                                <input
                                  id={`player-${playerIdx}-phone`}
                                  type="tel"
                                  inputMode="tel"
                                  autoComplete={`section-player-${playerIdx + 1} tel`}
                                  value={player.phone}
                                  onChange={(e) => updatePlayer(playerIdx, 'phone', e.target.value)}
                                  placeholder="671-555-0123"
                                  className={`${inputClass} bg-white`}
                                />
                                {playerErrors.phone && (
                                  <p className="text-red-500 text-xs mt-1">{playerErrors.phone}</p>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label htmlFor={`player-${playerIdx}-tshirt`} className="block text-sm font-medium text-neutral-700 mb-1.5">
                                  Shirt Size (optional)
                                </label>
                                <select
                                  id={`player-${playerIdx}-tshirt`}
                                  value={player.tshirt_size}
                                  onChange={(e) => updatePlayer(playerIdx, 'tshirt_size', e.target.value)}
                                  className={`${inputClass} bg-white`}
                                >
                                  <option value="">Select size…</option>
                                  <option value="S">S</option>
                                  <option value="M">M</option>
                                  <option value="L">L</option>
                                  <option value="XL">XL</option>
                                  <option value="2XL">2XL</option>
                                  <option value="3XL">3XL</option>
                                </select>
                              </div>
                              {tournament.handicap_required && (
                                <div>
                                  <label htmlFor={`player-${playerIdx}-handicap`} className="block text-sm font-medium text-neutral-700 mb-1.5">
                                    Handicap *
                                  </label>
                                  <input
                                    id={`player-${playerIdx}-handicap`}
                                    type="number"
                                    min={-10}
                                    max={54}
                                    step="0.1"
                                    value={player.handicap}
                                    onChange={(e) => updatePlayer(playerIdx, 'handicap', e.target.value)}
                                    placeholder="e.g., 16.0"
                                    className={`${inputClass} bg-white`}
                                  />
                                  {playerErrors.handicap && (
                                    <p className="text-red-500 text-xs mt-1">{playerErrors.handicap}</p>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-xs text-neutral-500 mt-4">
                      If teammate contact info is left blank, all team communications will go to the Team Captain.
                    </p>

                    <div className="pt-5 mt-5 border-t border-neutral-100 space-y-4">
                      <div>
                        <label htmlFor="registration-team-name" className="block text-sm font-medium text-neutral-700 mb-1.5">
                          Team Name
                        </label>
                        <input
                          id="registration-team-name"
                          autoComplete="off"
                          value={teamName}
                          onChange={(e) => setTeamName(e.target.value)}
                          placeholder={`Defaults to "${getDisplayTeamName('', players)}"`}
                          className={inputClass}
                        />
                        <p className="text-xs text-neutral-400 mt-1">Optional — defaults to player names</p>
                      </div>

                      {configuredCategories.length > 0 && (
                        <div>
                          <label htmlFor="registration-team-category" className="block text-sm font-medium text-neutral-700 mb-1.5">
                            Team Category <span className="text-red-500">*</span>
                          </label>
                          <select
                            id="registration-team-category"
                            value={teamCategory}
                            onChange={(e) => {
                              setTeamCategory(e.target.value);
                              setErrors((prev) => ({ ...prev, teamCategory: undefined }));
                            }}
                            className={`${inputClass} bg-white ${errors.teamCategory ? 'border-red-400 ring-2 ring-red-100' : ''}`}
                          >
                            <option value="">Select…</option>
                            {configuredCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          {errors.teamCategory && <p className="text-xs text-red-500 mt-1">{errors.teamCategory}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ---- STEP 3 (or 2 for individual): Waiver ---- */}
              {currentStep === waiverStep && (
                <div key="step-waiver">
                  <div className="st-panel">
                    <div className="st-panel-head mb-6">
                      <h2>Liability Waiver</h2>
                      <p className="text-sm text-neutral-500">
                        {players.length === 1
                          ? 'Please review and agree to continue'
                          : `All ${players.length} players must agree`}
                      </p>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-6 max-h-64 overflow-y-auto">
                      <LiabilityWaiver organizationName={organization?.name} waiverText={tournament.waiver_text} />
                    </div>

                    <div className="space-y-4">
                      {players.map((player, index) => (
                        <div key={index} className="p-4 bg-neutral-100 rounded-2xl">
                          <label className="flex items-start gap-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={player.waiver_accepted}
                              onChange={(e) => updatePlayer(index, 'waiver_accepted', e.target.checked)}
                              className="mt-1 w-5 h-5 min-w-[20px] rounded border-neutral-300 accent-brand-600"
                            />
                            <span className="text-sm text-neutral-700">
                              I, <strong>{player.name.trim() || `Player ${index + 1}`}</strong>, have read and agree to
                              the liability waiver
                            </span>
                          </label>
                          {errors.players[index]?.waiver_accepted && (
                            <p className="text-red-500 text-sm mt-2">{errors.players[index].waiver_accepted}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ---- FINAL STEP: Review & Pay ---- */}
              {currentStep === reviewStep && (
                <div key="step-review">
                  <div className="st-panel">
                    <div className="st-panel-head mb-6">
                      <h2>
                        {nothingDueNow ? 'Review & Confirm' : 'Review & Pay'}
                      </h2>
                      <p className="text-sm text-neutral-500">
                        {nothingDueNow
                          ? 'Confirm your registration details'
                          : 'Confirm your details before payment'}
                      </p>
                    </div>

                    <div className="space-y-4">
                      {players.map((player, index) => (
                        <div key={index} className="p-4 bg-neutral-100 rounded-2xl">
                          <p className="text-xs font-medium text-neutral-400 uppercase tracking-wider mb-1.5">
                            {index === 0
                              ? isIndividual
                                ? 'Player'
                                : 'Team Captain (Player 1)'
                              : `Player ${index + 1}`}
                          </p>
                          <p className="font-medium text-neutral-900">{player.name}</p>
                          {player.email && <p className="text-sm text-neutral-600">{player.email}</p>}
                          {player.phone && player.phone !== '+1671' && (
                            <p className="text-sm text-neutral-600">{player.phone}</p>
                          )}
                          {(player.tshirt_size || player.handicap) && (
                            <p className="text-xs text-neutral-500 mt-1">
                              {[
                                player.tshirt_size ? `Shirt: ${player.tshirt_size}` : null,
                                player.handicap ? `Handicap: ${player.handicap}` : null,
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </p>
                          )}
                        </div>
                      ))}

                      <div className="p-4 bg-neutral-100 rounded-2xl space-y-2">
                        {!isIndividual && (
                          <div className="flex justify-between items-baseline">
                            <span className="text-sm text-neutral-500">Team Name</span>
                            <span className="font-medium text-neutral-900">{displayTeamName}</span>
                          </div>
                        )}
                        {teamCategory && (
                          <div className="flex justify-between items-baseline">
                            <span className="text-sm text-neutral-500">Category</span>
                            <span className="font-medium text-neutral-900">{teamCategory}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-baseline">
                          <span className="text-sm text-neutral-500">Players</span>
                          <span className="font-medium text-neutral-900">{players.length}</span>
                        </div>
                        <div className="flex justify-between items-baseline">
                          <span className="text-sm text-neutral-500">Entry Fee</span>
                          <span className="text-lg font-bold text-neutral-900">
                            {isEmployeeValidated && pricesConfirmed ? (
                              <span className="inline-flex items-baseline gap-2">
                                {employeeSavingsCents > 0 && (
                                  <span className="text-sm font-normal text-neutral-400 line-through">
                                    {formatUsdFromCents(tournament.entry_fee || 0)}
                                  </span>
                                )}
                                <span className="text-green-700">{formatUsdFromCents(effectiveFeeCents)}</span>
                              </span>
                            ) : (
                              feeText
                            )}
                          </span>
                        </div>
                        {isEmployeeValidated && employeeValidation.employeeNumber && (
                          <div className="mt-2 flex items-center justify-between text-xs text-green-700">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <BadgeCheck className="h-3.5 w-3.5" />
                              Employee Discount ({employeeValidation.employeeNumber})
                            </span>
                            {employeeSavingsCents > 0 && pricesConfirmed && (
                              <span>-{formatUsdFromCents(employeeSavingsCents)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      {availableAddOns.length > 0 && (
                        <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3" data-testid="registration-addons-section">
                          <div className="flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                            <div>
                              <h3 className="text-sm font-semibold text-neutral-900">
                                Optional Add-Ons &amp; Super Tickets
                              </h3>
                              <p className="text-xs text-neutral-600">
                                Pre-order mulligans or super tickets now — ready for pickup at check-in.
                              </p>
                            </div>
                          </div>
                          <div className="space-y-2.5">
                            {availableAddOns.map((addOn) => {
                              const qty = selectedAddOns[addOn.id] || 0;
                              const cap = addOn.remaining_quantity != null
                                ? Math.min(addOn.max_quantity_per_order, addOn.remaining_quantity)
                                : addOn.max_quantity_per_order;
                              return (
                                <div
                                  key={addOn.id}
                                  className={`flex items-center justify-between gap-3 rounded-xl border bg-white p-3 transition-colors ${
                                    qty > 0 ? 'border-brand-500 ring-1 ring-brand-500/20' : 'border-neutral-200'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="text-sm font-semibold text-neutral-900">{addOn.name}</p>
                                      {pricesConfirmed && (
                                        <span className="text-xs font-bold text-brand-700">{formatUsdFromCents(addOn.price_cents)}</span>
                                      )}
                                      {addOn.remaining_quantity != null && addOn.remaining_quantity <= 15 && (
                                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                          {addOn.remaining_quantity} left
                                        </span>
                                      )}
                                    </div>
                                    {addOn.description && (
                                      <p className="text-xs text-neutral-500 mt-0.5">{addOn.description}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => updateAddOnQuantity(addOn, -1)}
                                      disabled={qty <= 0}
                                      aria-label={`Remove ${addOn.name}`}
                                      className="inline-flex items-center justify-center w-11 h-11 rounded-lg border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <span className="w-6 text-center text-sm font-semibold text-neutral-900" data-testid={`addon-qty-${addOn.id}`}>
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => updateAddOnQuantity(addOn, 1)}
                                      disabled={qty >= cap}
                                      aria-label={`Add ${addOn.name}`}
                                      className="inline-flex items-center justify-center w-11 h-11 rounded-lg border border-brand-600 bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="p-4 bg-neutral-100 rounded-2xl space-y-1.5">
                        {selectedAddOnItems.length > 0 && (
                          <>
                            <div className="flex justify-between items-baseline text-sm text-neutral-600">
                              <span>Entry Fee</span>
                              {entryFeeTotalCents != null && <span>{formatUsdFromCents(entryFeeTotalCents)}</span>}
                            </div>
                            {selectedAddOnItems.map(({ item, quantity }) => (
                              <div key={item.id} className="flex justify-between items-baseline text-sm text-neutral-600">
                                <span>{quantity}× {item.name}</span>
                                {pricesConfirmed && <span>{formatUsdFromCents(item.price_cents * quantity)}</span>}
                              </div>
                            ))}
                            {!pricesConfirmed && activeQuote && (
                              <div className="flex justify-between items-baseline text-sm text-neutral-600">
                                <span>Add-ons</span>
                                <span>{formatUsdFromCents(activeQuote.add_ons_total_cents)}</span>
                              </div>
                            )}
                            <div className="border-t border-neutral-200 pt-2 mt-1" />
                          </>
                        )}
                        <div className="flex justify-between items-baseline">
                          <span className="text-sm font-medium text-neutral-700">{waitlisted ? 'Total if a spot opens' : 'Total'}</span>
                          <span className="text-xl font-bold text-neutral-900" data-testid="registration-grand-total">
                            {totalText}
                          </span>
                        </div>
                      </div>

                      <div className="bg-brand-600/5 rounded-2xl p-4">
                        <p className="text-sm text-neutral-600">
                          {placesUnread
                            ? 'Nothing to pay yet.'
                            : fit === 'none'
                            ? 'Nothing to pay. This entry can’t be sent as it is.'
                            : waitlisted
                            ? 'Nothing to pay now. You pay only if a spot opens for you.'
                            : isOfflineMode
                            ? tournament.payment_instructions ||
                              'No online payment is required right now. Payment will be collected offline or on tournament day.'
                            : 'You will be redirected to complete payment securely online.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {fit === 'none' && <div className="mt-8">{noFit}</div>}
            {placesNote && <p role="status" className="mt-6 text-base font-semibold text-neutral-900">{placesNote}</p>}

            {/* Navigation Buttons */}
            <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              {currentStep > 1 ? (
                <button
                  type="button"
                  onClick={handleBack}
                  className="line-btn line-btn--ghost w-full sm:w-auto"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Back
                </button>
              ) : (
                <div />
              )}

              {currentStep < totalSteps ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="line-btn line-btn--brand w-full sm:w-auto"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : fit !== 'none' && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitState !== 'idle'}
                  className="line-btn line-btn--brand w-full sm:w-auto"
                >
                  {submitState === 'idle' && (
                    <>
                      {waitlisted
                        ? 'Join Waitlist'
                        : isOfflineMode
                          ? 'Complete Registration'
                          : 'Register & Pay'}
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                  {submitState === 'submitting' && (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting...
                    </span>
                  )}
                  {submitState === 'redirecting' && (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Redirecting to payment...
                    </span>
                  )}
                </button>
              )}
            </div>
            </>}
          </div>

          {/* RIGHT: what you are signing up for (one line on phones until opened) */}
          <div className="order-first lg:order-last">
            <div>
              <div className="st-summary">
                <button
                  type="button"
                  onClick={() => setMobileSummaryExpanded((open) => !open)}
                  aria-expanded={mobileSummaryExpanded}
                  aria-controls="registration-summary-body"
                  className="flex lg:hidden w-full min-h-[44px] items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <span className="block font-bold text-base text-neutral-900">Registration Summary</span>
                    <span className="block text-xs text-neutral-500 truncate">
                      {entry
                        ? tournament.name
                        : selectedAddOnItems.length > 0
                        ? `Total: ${totalText}`
                        : isEmployeeValidated && pricesConfirmed
                          ? formatUsdFromCents(effectiveFeeCents)
                          : feeText}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-neutral-500 shrink-0 transition-transform duration-200 ${
                      mobileSummaryExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <h3 className="st-summary-title hidden lg:block">Registration Summary</h3>

                <div
                  id="registration-summary-body"
                  data-testid="registration-summary-body"
                  className={`${mobileSummaryExpanded ? 'block mt-4 lg:mt-0' : 'hidden lg:block'}`}
                >

                <div className="space-y-3 mb-6">
                  <div className="flex items-start gap-3">
                    <Trophy className="w-5 h-5 mt-0.5 shrink-0 text-brand-600" strokeWidth={1.5} />
                    <div>
                      <p className="font-medium text-neutral-900 text-sm">{tournament.name}</p>
                    </div>
                  </div>
                  {tournament.event_date && (
                    <div className="flex items-center gap-3">
                      <Calendar className="w-5 h-5 shrink-0 text-brand-600" strokeWidth={1.5} />
                      <p className="text-sm text-neutral-600">{eventDateText(tournament)}</p>
                    </div>
                  )}
                  {tournament.location_name && (
                    <div className="flex items-center gap-3">
                      <MapPin className="w-5 h-5 shrink-0 text-brand-600" strokeWidth={1.5} />
                      <p className="text-sm text-neutral-600">{tournament.location_name}</p>
                    </div>
                  )}
                </div>

                <div className="border-t border-neutral-100 pt-4 mb-6">
                  {/* A saved entry has its own price, so this fee and count no longer speak for it. */}
                  {!entry && <>
                  <div className="flex justify-between items-baseline mb-2">
                    <span className="text-neutral-500 text-sm">Entry Fee</span>
                    {isEmployeeValidated && pricesConfirmed ? (
                      <div className="text-right">
                        {employeeSavingsCents > 0 && (
                          <span className="text-sm text-neutral-400 line-through mr-2">
                            {formatUsdFromCents(tournament.entry_fee || 0)}
                          </span>
                        )}
                        <span className="text-2xl font-bold text-green-700">
                          {formatUsdFromCents(effectiveFeeCents)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-2xl font-bold text-neutral-900">
                        {feeText}
                      </span>
                    )}
                  </div>
                  {isEmployeeValidated ? (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-green-700">
                      <BadgeCheck className="h-3.5 w-3.5" />
                      Employee rate applied ({employeeValidation.employeeNumber})
                    </p>
                  ) : (
                    <p className="text-xs text-neutral-400">
                      {!pricesConfirmed ? (entryFeeTotalCents == null ? null : 'for this entry') : tournament.capacity_unit === 'players' && teamSize > 1 && !allowPartialTeams && effectiveFeeCents > 0
                        ? `${formatUsdFromCents(effectiveFeeCents * teamSize)} for ${teamSize === 2 ? 'both' : `all ${teamSize}`} players`
                        : formatEntryUnitSubtitle(teamSize, allowPartialTeams, tournament.capacity_unit)}
                    </p>
                  )}
                  </>}

                  {!entry && selectedAddOnItems.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-neutral-100 space-y-1.5">
                      <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">Add-Ons</p>
                      {selectedAddOnItems.map(({ item, quantity }) => (
                        <div key={item.id} className="flex justify-between text-xs text-neutral-700">
                          <span>{quantity}× {item.name}</span>
                          {pricesConfirmed && <span className="font-semibold">{formatUsdFromCents(item.price_cents * quantity)}</span>}
                        </div>
                      ))}
                      <div className="flex justify-between items-baseline pt-2 border-t border-neutral-100">
                        <span className="text-xs font-semibold text-neutral-700">Order Total</span>
                        <span className="text-lg font-bold text-brand-700">{totalText}</span>
                      </div>
                    </div>
                  )}

                  {!entry && !placesUnread && capacitySummary.label && (
                    <div className="mt-4 space-y-1.5">
                      <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">Capacity</p>
                      <p className="text-sm text-neutral-600 leading-relaxed">{capacitySummary.label}</p>
                      {capacitySummary.secondaryLabel && (
                        <p className="text-xs text-neutral-400">{capacitySummary.secondaryLabel}</p>
                      )}
                    </div>
                  )}

                  {tournament.fee_includes && (
                    <div className="mt-4 space-y-1.5">
                      <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">Includes</p>
                      <p className="text-sm text-neutral-600 leading-relaxed">{tournament.fee_includes}</p>
                    </div>
                  )}

                  {tournament.tournament_info && (
                    <div className="mt-4 space-y-1.5">
                      <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">Tournament Info</p>
                      <p className="text-sm text-neutral-600 leading-relaxed whitespace-pre-line">
                        {tournament.tournament_info}
                      </p>
                    </div>
                  )}
                </div>

                {entry || fit === 'none' ? null : waitlisted ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                    <p className="text-xs text-amber-800 font-medium mb-1">Waitlist Registration</p>
                    <p className="text-xs text-amber-700">
                      {waitlistReason
                        ? `${waitlistReason} You will be notified if enough spots open up. No payment is required until confirmed.`
                        : publicFull && !totalAtCapacity
                        ? 'Public registration is currently full. Your registration will be added to the waitlist and notified if sponsor-reserved or public spots open up. No payment is required until confirmed.'
                        : 'This event is at capacity. Your registration will be added to the waitlist and you will be notified if a spot opens up. No payment is required until confirmed.'}
                    </p>
                  </div>
                ) : (
                  <div className="bg-brand-600/5 rounded-2xl p-3">
                    <p className="text-xs text-neutral-600">
                      {isOfflineMode
                        ? tournament.payment_instructions ||
                          'Payment is collected offline (cash/check or organizer instructions).'
                        : 'You will be redirected to complete payment securely after submitting.'}
                    </p>
                  </div>
                )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <LineFooter
        orgName={lineOrgName}
        logoUrl={lineLogoUrl}
        logoOnPlate={lineLogoOnPlate}
        homeTo={lineLinks.hub}
        links={siteNav(tournament, lineLinks)}
        contact={orgContact(organization)}
      />
    </div>
  );
};
