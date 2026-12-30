import { useLatestRequest } from '../hooks/useLatestRequest';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuthToken } from '../hooks/useAuthToken';
import { useOrganization } from '../components/OrganizationProvider';
import { useAdmin } from '../contexts';
import { useGolferChannel } from '../hooks/useGolferChannel';
import { api, type Golfer as ApiGolfer, type Registration as ApiRegistration, type TeamMember as ApiTeamMember, type Tournament } from '../services/api';
import { AmountPaidField } from '../components/AmountPaidField';
import { CheckInWaiver } from '../components/CheckInWaiver';
import {
  Search,
  UserCheck,
  UserPlus,
  ArrowLeft,
  RefreshCw,
  CheckCircle,
  RotateCcw,
  Users,
  Loader2,
  PartyPopper,
  ShieldCheck,
  X,
  AlertTriangle,
  CalendarClock,
  Flag,
  ChevronRight,
  Building2,
  BadgeCheck,
  Clock,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminEventPath } from '../utils/adminRoutes';
import { formatDateTime } from '../utils/dates';
import { isFeatureEnabled } from '../utils/features';
import { alreadyPaidMessage, amountShown, amountToSend, changedAmount, compsText, paidMessage, refusalReason, withSaved, type SentAmount, type TypedAmount } from '../utils/paidAmount';
import {
  ALPHA_LANES,
  type AlphaLane,
  compareByLastName,
  countByAlphaLane,
  matchesAlphaLane,
} from '../utils/checkInLanes';

type QueueTab = 'not_checked_in' | 'paid' | 'not_paid' | 'checked_in' | 'waitlist' | 'all';

const BASE_QUEUE_CONFIG: { key: QueueTab; label: string; activeColor: string }[] = [
  { key: 'not_checked_in', label: 'Ready', activeColor: 'bg-brand-600 text-white' },
  { key: 'paid', label: 'Paid', activeColor: 'bg-green-600 text-white' },
  { key: 'not_paid', label: 'Not Paid', activeColor: 'bg-amber-500 text-white' },
  { key: 'checked_in', label: 'Checked In', activeColor: 'bg-brand-500 text-white' },
  { key: 'waitlist', label: 'Waitlist', activeColor: 'bg-purple-600 text-white' },
  { key: 'all', label: 'All', activeColor: 'bg-gray-700 text-white' },
];

const formatCurrency = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

const startingPositionSummary = (golfer: Pick<ApiGolfer, 'hole_position_label' | 'starting_hole_description'>) => {
  if (!golfer.hole_position_label && !golfer.starting_hole_description) return null;

  return {
    label: golfer.hole_position_label ? `Start ${golfer.hole_position_label}` : 'Start assigned',
    description: golfer.starting_hole_description || null,
  };
};

// Signing is one-way. A snapshot fetched before the write may still contain
// null, so preserve a signature already confirmed by the server.
function keepSignedWaivers(golfer: ApiGolfer, current?: ApiGolfer): ApiGolfer {
  return {
    ...golfer,
    waiver_accepted_at: golfer.waiver_accepted_at ?? current?.waiver_accepted_at ?? null,
    waiver_signed: golfer.waiver_signed || Boolean(current?.waiver_signed),
    partner_waiver_accepted_at: golfer.partner_waiver_accepted_at ?? current?.partner_waiver_accepted_at,
  };
}

const VerifyMethodSelect: React.FC<{ value: string; onChange: (method: string) => void; className: string }> = ({ value, onChange, className }) => (
  <select aria-label="Payment method" value={value} onChange={(e) => onChange(e.target.value)} className={className}>
    <option value="swipe_simple_confirmed">SwipeSimple Confirmed</option>
    <option value="cash">Cash</option>
    <option value="check">Check</option>
    <option value="credit">Credit Card</option>
  </select>
);

export const OrgCheckInPage: React.FC = () => {
  const { requestConfirmation, confirmationDialog } = useConfirmDialog();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const { organization } = useOrganization();
  const { isStationOnly } = useAdmin();
  const { getToken } = useAuthToken();

  const [golfers, setGolfers] = useState<ApiGolfer[]>([]);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [registrations, setRegistrations] = useState<ApiRegistration[]>([]);
  const [checkingInMemberId, setCheckingInMemberId] = useState<number | null>(null);
  const [tournamentName, setTournamentName] = useState('');
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeQueue, setActiveQueue] = useState<QueueTab>('not_checked_in');
  const [activeLane, setActiveLane] = useState<AlphaLane>('all');
  const [checkingIn, setCheckingIn] = useState<number | null>(null);
  const [selectedGolfer, setSelectedGolfer] = useState<ApiGolfer | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  // While a payment is being saved, its form stays open and no other entry can be picked.
  const [savingPayment, setSavingPayment] = useState(false);
  const [verifyingTeam, setVerifyingTeam] = useState<{ id: number; typed: TypedAmount; method: string } | null>(null);
  const [verifyMethod, setVerifyMethod] = useState('swipe_simple_confirmed');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyAmount, setVerifyAmount] = useState<TypedAmount>(null);
  const [revenue, setRevenue] = useState<number>(0);
  const [comps, setComps] = useState(0);
  const [confirmingCheckIn, setConfirmingCheckIn] = useState<ApiGolfer | null>(null);

  // Atomic Promote + Pay + Check-In modal state
  const [promotingGolfer, setPromotingGolfer] = useState<ApiGolfer | null>(null);
  const [promoteMarkPaid, setPromoteMarkPaid] = useState(true);
  const [promoteMethod, setPromoteMethod] = useState('cash');
  const [promoteAmount, setPromoteAmount] = useState<TypedAmount>(null);
  const [promoteReceipt, setPromoteReceipt] = useState('');
  const [promoteNotes, setPromoteNotes] = useState('');
  const [submittingPromote, setSubmittingPromote] = useState(false);

  // What was filled in for one player is never sent for the next.
  const clearVerifyForm = useCallback(() => {
    setVerifyMethod('swipe_simple_confirmed');
    setVerifyNotes('');
    setVerifyAmount(null);
  }, []);
  useEffect(clearVerifyForm, [clearVerifyForm, selectedGolfer?.id]);

  const waiverEnabled = tournament?.waiver_enabled !== false;
  const eventFeatures = tournament?.features ?? organization?.features;
  const alphaLanesEnabled = isFeatureEnabled(eventFeatures, 'checkin_alpha_lanes', false);
  const waitlistEnabled = isFeatureEnabled(eventFeatures, 'waitlist', true);

  useEffect(() => {
    if (!alphaLanesEnabled && activeLane !== 'all') {
      setActiveLane('all');
    }
  }, [alphaLanesEnabled, activeLane]);

  useGolferChannel({
    onGolferUpdated: (updatedGolfer) => {
      if (!tournament?.id || (updatedGolfer.tournament_id != null && updatedGolfer.tournament_id !== tournament.id)) {
        return;
      }
      if (updatedGolfer.registration_status === 'cancelled') {
        setGolfers(prev => prev.filter(g => g.id !== updatedGolfer.id));
        return;
      }
      setGolfers(prev => {
        const exists = prev.some(g => g.id === updatedGolfer.id);
        if (!exists) return [...prev, updatedGolfer];
        return prev.map(g => (g.id === updatedGolfer.id ? keepSignedWaivers({ ...g, ...updatedGolfer }, g) : g));
      });
    },
    onGolferCreated: (newGolfer) => {
      if (!tournament?.id || (newGolfer.tournament_id != null && newGolfer.tournament_id !== tournament.id)) {
        return;
      }
      if (newGolfer.registration_status === 'confirmed' || newGolfer.registration_status === 'waitlist') {
        setGolfers(prev => [...prev.filter(g => g.id !== newGolfer.id), newGolfer]);
      }
    },
    onGolferDeleted: (golferId) => {
      setGolfers(prev => prev.filter(g => g.id !== golferId));
    },
  });

  const startRefresh = useLatestRequest(`${organization?.slug}/${tournamentSlug}`);

  const fetchData = useCallback(async () => {
    if (!organization || !tournamentSlug) return;

    const isCurrent = startRefresh();
    if (!isCurrent()) return;

    try {
      const token = await getToken();
      if (!isCurrent()) return;
      if (!token) return;

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/admin/organizations/${organization.slug}/tournaments/${tournamentSlug}`,
        { headers: { 'Authorization': `Bearer ${token}` } }
      );

      if (!response.ok) throw new Error('Failed to fetch data');

      const data = await response.json();
      if (!isCurrent()) return;
      setTournament(data.tournament || null);
      setTournamentName(data.tournament?.name || '');
      
      if (data.stats?.revenue != null) {
        setRevenue(data.stats.revenue);
        setComps(data.stats.comp ?? 0);
      }

      const active: ApiGolfer[] = (data.golfers || []).filter(
        (g: ApiGolfer) => g.registration_status === 'confirmed' || g.registration_status === 'waitlist'
      );
      setGolfers((current) => {
        const byId = new Map(current.map((golfer) => [golfer.id, golfer]));
        return active.map((golfer) => keepSignedWaivers(golfer, byId.get(golfer.id)));
      });
      setSelectedGolfer((current) => {
        const refreshed = current && active.find((golfer) => golfer.id === current.id);
        return refreshed ? keepSignedWaivers(refreshed, current) : null;
      });

      if (data.tournament?.id) {
        try {
          const allRegistrations: ApiRegistration[] = [];
          let page = 1;
          let totalPages = 1;
          while (page <= totalPages) {
            const regRes = await fetch(
              `${import.meta.env.VITE_API_URL}/api/v1/tournaments/${data.tournament.id}/registrations?registration_status=confirmed&per_page=200&page=${page}`,
              { headers: { 'Authorization': `Bearer ${token}` } }
            );
            if (!regRes.ok) break;
            const regData = await regRes.json();
            if (!isCurrent()) return;
            if (Array.isArray(regData.registrations)) {
              allRegistrations.push(...regData.registrations);
            }
            totalPages = Number(regData.meta?.total_pages) || 1;
            page += 1;
          }
          if (!isCurrent()) return;
          setRegistrations((current) => {
            const membersById = new Map(current.flatMap((registration) =>
              registration.team_members.map((member) => [member.id, member] as const)
            ));
            return allRegistrations.map((registration) => ({
              ...registration,
              team_members: registration.team_members.map((member) => {
                const signed = membersById.get(member.id);
                return {
                  ...member,
                  waiver_accepted_at: member.waiver_accepted_at ?? signed?.waiver_accepted_at ?? null,
                  waiver_signed: member.waiver_signed || Boolean(signed?.waiver_signed),
                };
              }),
            }));
          });
        } catch {
          // Non-fatal: legacy golfer check-in remains available
        }
      }
    } catch {
      if (!isCurrent()) return;
      toast.error('Failed to load golfers');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [organization, tournamentSlug, getToken, startRefresh]);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const confirmedGolfers = useMemo(
    () => golfers.filter((g) => g.registration_status === 'confirmed'),
    [golfers]
  );

  const waitlistedGolfers = useMemo(
    () => golfers.filter((g) => g.registration_status === 'waitlist'),
    [golfers]
  );

  const queueConfig = useMemo(
    () => BASE_QUEUE_CONFIG.filter((q) => q.key !== 'waitlist' || waitlistEnabled || waitlistedGolfers.length > 0),
    [waitlistEnabled, waitlistedGolfers.length]
  );

  const golferIdSet = useMemo(
    () => new Set(golfers.map((g) => g.id)),
    [golfers]
  );

  const standaloneRegistrations = useMemo(
    () =>
      registrations.filter((reg) => !reg.golfer_id || !golferIdSet.has(reg.golfer_id)),
    [registrations, golferIdSet]
  );

  const getRegistrationLaneTarget = useCallback((reg: ApiRegistration) => {
    const captain = reg.team_members.find((m) => m.is_captain) || reg.team_members[0];
    return { name: captain?.name || reg.contact_name || reg.display_team_name };
  }, []);

  const matchesRegistrationLane = useCallback((reg: ApiRegistration, lane: AlphaLane): boolean => {
    if (lane === 'all') return true;
    return matchesAlphaLane(getRegistrationLaneTarget(reg), lane);
  }, [getRegistrationLaneTarget]);

  const queueBaseRegistrations = useMemo(() => {
    switch (activeQueue) {
      case 'not_checked_in':
        return standaloneRegistrations.filter((reg) => !reg.all_checked_in);
      case 'paid':
        return standaloneRegistrations.filter((reg) => reg.payment_status === 'paid' && !reg.all_checked_in);
      case 'not_paid':
        return standaloneRegistrations.filter((reg) => reg.payment_status !== 'paid');
      case 'checked_in':
        return standaloneRegistrations.filter((reg) => reg.checked_in_count > 0);
      case 'waitlist':
        return [];
      case 'all':
      default:
        return standaloneRegistrations;
    }
  }, [standaloneRegistrations, activeQueue]);

  const stats = useMemo(() => {
    const regPlayerCount = (reg: ApiRegistration) =>
      reg.team_members.length > 0 ? reg.team_members.length : Math.max(reg.player_count || 1, 1);

    const regTotal = standaloneRegistrations.reduce((sum, reg) => sum + regPlayerCount(reg), 0);
    const regCheckedIn = standaloneRegistrations.reduce((sum, reg) => sum + (reg.checked_in_count || 0), 0);
    const regPaid = standaloneRegistrations
      .filter((reg) => reg.payment_status === 'paid')
      .reduce((sum, reg) => sum + regPlayerCount(reg), 0);
    const regNotPaid = standaloneRegistrations
      .filter((reg) => reg.payment_status !== 'paid')
      .reduce((sum, reg) => sum + regPlayerCount(reg), 0);

    const total = confirmedGolfers.length + regTotal;
    const checkedIn = confirmedGolfers.filter(g => g.checked_in_at).length + regCheckedIn;
    const paid = confirmedGolfers.filter(g => g.payment_status === 'paid').length + regPaid;
    const notPaid = confirmedGolfers.filter(g => g.payment_status !== 'paid').length + regNotPaid;
    return { total, checkedIn, paid, notPaid, waitlist: waitlistedGolfers.length };
  }, [confirmedGolfers, waitlistedGolfers, standaloneRegistrations]);

  const queueCounts: Record<QueueTab, number> = useMemo(() => ({
    not_checked_in:
      confirmedGolfers.filter(g => !g.checked_in_at).length +
      standaloneRegistrations.filter(r => !r.all_checked_in).length,
    paid:
      confirmedGolfers.filter(g => g.payment_status === 'paid' && !g.checked_in_at).length +
      standaloneRegistrations.filter(r => r.payment_status === 'paid' && !r.all_checked_in).length,
    not_paid:
      confirmedGolfers.filter(g => g.payment_status !== 'paid').length +
      standaloneRegistrations.filter(r => r.payment_status !== 'paid').length,
    checked_in:
      confirmedGolfers.filter(g => g.checked_in_at).length +
      standaloneRegistrations.filter(r => r.checked_in_count > 0).length,
    waitlist: waitlistedGolfers.length,
    all: confirmedGolfers.length + standaloneRegistrations.length,
  }), [confirmedGolfers, waitlistedGolfers, standaloneRegistrations]);

  const queueBaseGolfers = useMemo(() => {
    switch (activeQueue) {
      case 'not_checked_in':
        return confirmedGolfers.filter(g => !g.checked_in_at);
      case 'paid':
        return confirmedGolfers.filter(g => g.payment_status === 'paid' && !g.checked_in_at);
      case 'not_paid':
        return confirmedGolfers.filter(g => g.payment_status !== 'paid');
      case 'checked_in':
        return confirmedGolfers.filter(g => g.checked_in_at);
      case 'waitlist':
        return waitlistedGolfers;
      case 'all':
      default:
        return confirmedGolfers;
    }
  }, [confirmedGolfers, waitlistedGolfers, activeQueue]);

  const laneCounts = useMemo(() => {
    const golferLanes = countByAlphaLane(queueBaseGolfers);
    const regTargets = queueBaseRegistrations.map((reg) => getRegistrationLaneTarget(reg));
    const regLanes = countByAlphaLane(regTargets);
    return {
      all: golferLanes.all + regLanes.all,
      a_j: golferLanes.a_j + regLanes.a_j,
      k_z: golferLanes.k_z + regLanes.k_z,
    };
  }, [queueBaseGolfers, queueBaseRegistrations, getRegistrationLaneTarget]);

  const filteredGolfers = useMemo(() => {
    let filtered = [...queueBaseGolfers];

    if (alphaLanesEnabled && activeLane !== 'all') {
      filtered = filtered.filter((g) => matchesAlphaLane(g, activeLane));
    }

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(g =>
        g.name.toLowerCase().includes(term) ||
        g.email.toLowerCase().includes(term) ||
        g.phone.includes(term) ||
        (g.company && g.company.toLowerCase().includes(term)) ||
        (g.partner_name && g.partner_name.toLowerCase().includes(term)) ||
        (g.team_name && g.team_name.toLowerCase().includes(term)) ||
        (g.employee_number && g.employee_number.toLowerCase().includes(term))
      );
    }

    filtered.sort((a, b) => {
      if (a.checked_in_at && !b.checked_in_at) return 1;
      if (!a.checked_in_at && b.checked_in_at) return -1;
      return alphaLanesEnabled ? compareByLastName(a, b) : a.name.localeCompare(b.name);
    });

    return filtered;
  }, [queueBaseGolfers, alphaLanesEnabled, activeLane, searchTerm]);

  const openPromoteModal = (golfer: ApiGolfer) => {
    setPromotingGolfer(golfer);
    setPromoteMarkPaid(golfer.payment_status !== 'paid');
    setPromoteMethod('cash');
    setPromoteAmount(null);
    setPromoteReceipt('');
    setPromoteNotes('');
  };

  const handlePromoteAndCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promotingGolfer) return;

    const shouldRecordPayment = promotingGolfer.payment_status !== 'paid' && promoteMarkPaid;
    const payload: {
      mark_paid: boolean;
      payment_method?: string;
      receipt_number?: string;
      payment_notes?: string;
    } = {
      mark_paid: shouldRecordPayment,
    };
    let amount: SentAmount | undefined;

    if (shouldRecordPayment) {
      const { sent, problem } = amountToSend(promoteAmount, promotingGolfer.amount_due_cents);
      if (!sent) {
        toast.error(problem);
        return;
      }
      payload.payment_method = promoteMethod;
      amount = sent;
      if (promoteReceipt.trim()) payload.receipt_number = promoteReceipt.trim();
      if (promoteNotes.trim()) payload.payment_notes = promoteNotes.trim();
    }

    setSubmittingPromote(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/golfers/${promotingGolfer.id}/promote_and_checkin`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, ...amount }),
        }
      );

      if (!response.ok) {
        const answer = await response.json().catch(() => null);
        const owedNow = changedAmount(answer);
        if (owedNow !== undefined) setPromotingGolfer({ ...promotingGolfer, amount_due_cents: owedNow });
        throw new Error(refusalReason(answer, 'Failed to promote and check in'));
      }

      const answer = await response.json().catch(() => null);
      toast.success(
        shouldRecordPayment
          ? `${paidMessage(answer?.name ?? promotingGolfer.name, answer)}. Promoted and checked in.`
          : `${answer?.name ?? promotingGolfer.name} promoted and checked in!`,
        { duration: 2500 }
      );
      setPromotingGolfer(null);
      setSelectedGolfer((open) => (open?.id === promotingGolfer.id ? null : open));
      setGolfers((prev) => withSaved(prev, answer));
      void fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to promote and check in');
    } finally {
      setSubmittingPromote(false);
    }
  };

  const filteredRegistrations = useMemo(() => {
    let filtered = [...queueBaseRegistrations];

    if (alphaLanesEnabled && activeLane !== 'all') {
      filtered = filtered.filter((reg) => matchesRegistrationLane(reg, activeLane));
    }

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter((reg) =>
        reg.display_team_name.toLowerCase().includes(term) ||
        (reg.contact_name && reg.contact_name.toLowerCase().includes(term)) ||
        (reg.contact_email && reg.contact_email.toLowerCase().includes(term)) ||
        (reg.contact_phone && reg.contact_phone.includes(term)) ||
        (reg.company && reg.company.toLowerCase().includes(term)) ||
        reg.team_members.some(
          (member) =>
            member.name.toLowerCase().includes(term) ||
            (member.email && member.email.toLowerCase().includes(term)) ||
            (member.phone && member.phone.includes(term))
        )
      );
    }

    return filtered;
  }, [queueBaseRegistrations, alphaLanesEnabled, activeLane, matchesRegistrationLane, searchTerm]);

  const markTeamMemberWaiverSigned = async (registrationId: number, memberId: number) => {
    const { team_member } = await api.markTeamMemberWaiverSigned(memberId);
    setRegistrations((current) => current.map((registration) => registration.id === registrationId ? {
      ...registration,
      team_members: registration.team_members.map((member) => member.id === memberId ? {
        ...member,
        waiver_accepted_at: team_member.waiver_accepted_at,
        waiver_signed: team_member.waiver_signed,
      } : member),
    } : registration));
  };

  const markGolferWaiverSigned = async (id: number, partner = false) => {
    const signed = await api.markGolferWaiverSigned(id, partner);
    const applyWaiver = (golfer: ApiGolfer): ApiGolfer => partner
      ? { ...golfer, partner_waiver_accepted_at: signed.partner_waiver_accepted_at }
      : { ...golfer, waiver_accepted_at: signed.waiver_accepted_at, waiver_signed: signed.waiver_signed };
    setGolfers((current) => current.map((golfer) => golfer.id === id ? applyWaiver(golfer) : golfer));
    setSelectedGolfer((current) => current?.id === id ? applyWaiver(current) : current);
  };

  const handleTeamMemberCheckIn = async (registration: ApiRegistration, member: ApiTeamMember) => {
    if (registration.payment_status !== 'paid') {
      toast.error('Verify team payment before checking in players');
      return;
    }
    setCheckingInMemberId(member.id);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const action = member.checked_in ? 'undo_check_in' : 'check_in';
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/team_members/${member.id}/${action}`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update check-in status');
      }

      const data = await response.json();
      if (data.registration) {
        setRegistrations((prev) =>
          prev.map((reg) => (reg.id === data.registration.id ? data.registration : reg))
        );
      }
      toast.success(
        member.checked_in ? `Undid check-in for ${member.name}` : `${member.name} checked in`,
        { duration: 2000 }
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update check-in');
    } finally {
      setCheckingInMemberId(null);
    }
  };

  const handleVerifyRegistrationPayment = async (registration: ApiRegistration) => {
    const { sent, problem } = amountToSend(verifyingTeam?.typed ?? null, registration.amount_due_cents);
    if (!sent) {
      toast.error(problem);
      return;
    }

    setSavingPayment(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/registrations/${registration.id}/verify_payment`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_method: verifyingTeam?.method, ...sent }),
        }
      );

      if (!response.ok) {
        const answer = await response.json().catch(() => null);
        const owedNow = changedAmount(answer);
        if (owedNow !== undefined) setRegistrations((prev) => prev.map((reg) => (reg.id === registration.id ? { ...reg, amount_due_cents: owedNow } : reg)));
        throw new Error(refusalReason(answer, 'Failed to verify payment'));
      }

      const data = await response.json();
      if (data.registration) {
        setRegistrations((prev) =>
          prev.map((reg) => (reg.id === data.registration.id ? data.registration : reg))
        );
      }
      setVerifyingTeam(null);
      if (data.already_paid) toast.error(alreadyPaidMessage(data.registration ?? {}, registration.display_team_name), { duration: 10_000 });
      else toast.success(`Payment verified for ${data.registration?.display_team_name ?? registration.display_team_name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to verify payment');
    } finally {
      setSavingPayment(false);
    }
  };

  const requestCheckIn = (golfer: ApiGolfer) => {
    if (golfer.checked_in_at) return;
    if (golfer.payment_status !== 'paid') {
      toast.error('Payment must be verified before check-in');
      setSelectedGolfer(golfer);
      return;
    }
    setConfirmingCheckIn(golfer);
  };

  const executeCheckIn = async (golfer: ApiGolfer) => {
    setConfirmingCheckIn(null);
    setCheckingIn(golfer.id);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/golfers/${golfer.id}/check_in`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }
      );

      if (!response.ok) throw new Error('Failed to check in');

      toast.success(`${golfer.name} checked in!`, { duration: 2000 });
      setSelectedGolfer((open) => (open?.id === golfer.id ? null : open));
      await fetchData();
    } catch {
      toast.error(`Failed to check in ${golfer.name}`);
    } finally {
      setCheckingIn(null);
    }
  };

  const handleUndoCheckIn = async (golfer: ApiGolfer) => {
    if (!golfer.checked_in_at) return;
    if (!await requestConfirmation({
      title: 'Undo check-in?',
      description: `${golfer.name} will return to the line of players who still need to check in.`,
      confirmLabel: 'Undo check-in',
      tone: 'danger',
    })) return;

    setCheckingIn(golfer.id);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/golfers/${golfer.id}/undo_check_in`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to undo check-in');
      }

      toast.success(`${golfer.name} is no longer checked in`, { duration: 2000 });
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to undo check-in for ${golfer.name}`);
    } finally {
      setCheckingIn(null);
    }
  };

  const handleVerifyPayment = async (golfer: ApiGolfer) => {
    const { sent, problem } = amountToSend(verifyAmount, golfer.amount_due_cents);
    if (!sent) {
      toast.error(problem);
      return;
    }

    setSavingPayment(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/v1/golfers/${golfer.id}/verify_payment`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_method: verifyMethod, notes: verifyNotes, ...sent }),
        }
      );

      if (!response.ok) {
        const answer = await response.json().catch(() => null);
        const owedNow = changedAmount(answer);
        if (owedNow !== undefined) setSelectedGolfer((current) => current?.id === golfer.id ? { ...current, amount_due_cents: owedNow } : current);
        throw new Error(refusalReason(answer, 'Failed to verify payment'));
      }

      const answer = await response.json().catch(() => null);
      if (answer?.already_paid) toast.error(alreadyPaidMessage(answer, golfer.name), { duration: 10_000 });
      else toast.success(`Payment verified for ${answer?.name ?? golfer.name}`);
      // The payment is saved. A slow reload must not hold up the desk.
      setGolfers((prev) => withSaved(prev, answer));
      setSelectedGolfer((current) => current && withSaved([current], answer)[0]);
      void fetchData();
      setVerifyingPayment(false);
      clearVerifyForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed');
    } finally {
      setSavingPayment(false);
    }
  };

  const getRowStyle = (golfer: ApiGolfer) => {
    if (golfer.registration_status === 'waitlist') {
      return 'bg-white hover:bg-purple-50/40 border border-gray-200 border-l-4 border-l-purple-500';
    }
    if (golfer.checked_in_at) return 'bg-gray-50 opacity-60';
    if (golfer.payment_status === 'paid') return 'bg-white hover:bg-gray-50 border border-gray-200';
    return 'bg-white hover:bg-gray-50 border border-gray-200 border-l-4 border-l-amber-500';
  };

  if (loading) {
    return (
      <div data-static-flow className="min-h-[50vh] flex items-center justify-center rounded-[28px] bg-white">
        <Loader2 className="w-12 h-12 animate-spin text-brand-600" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-20 lg:pb-0 text-gray-900 overflow-x-hidden" data-static-flow>
      {confirmationDialog}
      {/* Compact Check-In Header */}
      <section className="overflow-hidden rounded-2xl sm:rounded-[28px] shadow-sm border border-gray-200">
        <div className="bg-brand-600 px-3.5 py-3 sm:px-5 sm:py-4">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {!isStationOnly && (
                <Link
                  to={adminEventPath(tournamentSlug || '')}
                  aria-label="Back to Admin"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Back to Admin</span>
                </Link>
              )}
              <div className="min-w-0">
                <h1 className="text-base sm:text-xl font-bold text-white truncate">
                  {tournamentName || 'Check-In Station'}
                </h1>
                <p className="text-xs text-white/80 truncate">
                  Check-In Station
                  {revenue > 0 && !isStationOnly && (
                    <span className="ml-1.5 text-white/90 font-medium">
                      · Revenue: {formatCurrency(revenue)} {compsText(comps)}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchData}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 bg-white/15 hover:bg-white/25 text-white text-sm font-medium rounded-xl transition-colors shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Compact Stats Bar */}
        <div className="bg-white px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="max-w-6xl mx-auto grid grid-cols-4 gap-2 sm:gap-4">
            <div className="text-center">
              <div className="flex items-center justify-center gap-1 text-green-600">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span className="text-lg sm:text-xl font-bold tabular-nums">{stats.checkedIn}</span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-500">Checked In</p>
            </div>
            <div className="text-center">
              <div className="flex items-center justify-center gap-1 text-green-600">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span className="text-lg sm:text-xl font-bold tabular-nums">{stats.paid}</span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-500">Paid</p>
            </div>
            <div className="text-center">
              <div className="flex items-center justify-center gap-1 text-amber-600">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="text-lg sm:text-xl font-bold tabular-nums">{stats.notPaid}</span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-500">Not Paid</p>
            </div>
            <div className="text-center">
              <div className="flex items-center justify-center gap-1 text-gray-600">
                <Users className="w-4 h-4 shrink-0" />
                <span className="text-lg sm:text-xl font-bold tabular-nums">{stats.total}</span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-500">All</p>
            </div>
          </div>

          <div className="max-w-6xl mx-auto mt-2.5 flex items-center gap-3">
            <div className="h-2 flex-1 bg-gray-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-green-500 to-green-400 transition-[width] duration-500"
                style={{ width: `${stats.total > 0 ? (stats.checkedIn / stats.total) * 100 : 0}%` }}
              />
            </div>
            <p className="text-xs font-medium text-gray-500 shrink-0 tabular-nums">
              {stats.total > 0
                ? `${Math.round((stats.checkedIn / stats.total) * 100)}% checked in`
                : 'No golfers registered'}
            </p>
          </div>
        </div>
      </section>

      {/* Queue Tabs + Optional Alpha Lanes */}
      <div className="rounded-[28px] border border-gray-200 bg-white px-4 py-3 space-y-3">
        <div className="max-w-6xl mx-auto flex gap-2 overflow-x-auto pb-1 -mb-1">
          {queueConfig.map((q) => (
            <button
              key={q.key}
              onClick={() => setActiveQueue(q.key)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-sm font-medium transition whitespace-nowrap ${
                activeQueue === q.key
                  ? q.activeColor
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
            >
              {q.label}
              <span className="ml-1.5 opacity-75">{queueCounts[q.key]}</span>
            </button>
          ))}
        </div>

        {alphaLanesEnabled && (
          <div className="max-w-6xl mx-auto flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400 mr-1">
              Check-In Lane
            </span>
            {ALPHA_LANES.map((lane) => {
              const isActive = activeLane === lane.key;
              return (
                <button
                  key={lane.key}
                  type="button"
                  onClick={() => setActiveLane(lane.key)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold transition inline-flex items-center gap-2 ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                  aria-pressed={isActive}
                >
                  <span>{lane.label}</span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${
                      isActive ? 'bg-white/20 text-white' : 'bg-white text-gray-600'
                    }`}
                  >
                    {laneCounts[lane.key]}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Search */}
      <div className="sticky top-0 z-10 rounded-[28px] border border-gray-200 bg-white px-4 py-4 shadow-sm">
        <div className="max-w-6xl mx-auto">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search by name, partner, team, email, or phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-white border border-gray-300 rounded-xl text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent text-lg"
              autoFocus
            />
          </div>
        </div>
      </div>

      {/* Team Registrations (Per-Player Check-In) */}
      {filteredRegistrations.length > 0 && (
        <section className="max-w-6xl mx-auto space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide flex items-center gap-2">
              <Users className="w-4 h-4 text-brand-600" />
              Team Registrations ({filteredRegistrations.length})
            </h2>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {filteredRegistrations.map((reg) => (
              <div
                key={reg.id}
                className={`min-w-0 overflow-hidden rounded-2xl border bg-white p-4 shadow-sm ${
                  reg.payment_status !== 'paid'
                    ? 'border-gray-200 border-l-4 border-l-amber-500'
                    : reg.all_checked_in
                      ? 'border-green-200 bg-green-50/30'
                      : 'border-gray-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap sm:gap-3 mb-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-gray-900 truncate max-w-full">{reg.display_team_name}</h3>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          reg.all_checked_in
                            ? 'bg-green-100 text-green-700'
                            : reg.checked_in_count > 0
                              ? 'bg-brand-100 text-brand-700'
                              : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {reg.checked_in_count}/{reg.player_count} checked in
                      </span>
                      {reg.payment_status === 'paid' ? (
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full ${
                            reg.payment_type === 'sponsor'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-green-100 text-green-700'
                          }`}
                        >
                          {reg.payment_type === 'sponsor' ? 'Sponsored' : 'Paid'}
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                          Unpaid
                        </span>
                      )}
                    </div>
                    {reg.starting_position_label && (
                      <p className="text-xs text-brand-700 mt-1 flex items-center gap-1">
                        <Flag className="w-3.5 h-3.5" />
                        Start {reg.starting_position_label}
                      </p>
                    )}
                    {reg.add_ons_summary && (
                      <div
                        data-testid="checkin-addons-badge"
                        className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-900"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{reg.add_ons_summary}</span>
                      </div>
                    )}
                  </div>

                  {reg.payment_status !== 'paid' && verifyingTeam?.id !== reg.id && (
                    <button
                      type="button"
                      onClick={() => setVerifyingTeam({ id: reg.id, typed: null, method: 'swipe_simple_confirmed' })}
                      disabled={savingPayment}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shrink-0"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verify Payment
                    </button>
                  )}
                </div>

                {verifyingTeam?.id === reg.id && reg.payment_status !== 'paid' && (
                  <fieldset disabled={savingPayment} className="mb-3 min-w-0 space-y-3">
                    <VerifyMethodSelect
                      value={verifyingTeam.method}
                      onChange={(method) => setVerifyingTeam({ ...verifyingTeam, method })}
                      className="w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-gray-900 text-base focus:ring-2 focus:ring-brand-500"
                    />
                    <AmountPaidField owed={reg.amount_due_cents} typed={verifyingTeam.typed} onType={(typed) => setVerifyingTeam({ ...verifyingTeam, typed })} />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setVerifyingTeam(null)}
                        className="min-h-[44px] flex-1 rounded-xl bg-gray-100 px-4 py-2 text-sm text-gray-600 hover:bg-gray-200 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyRegistrationPayment(reg)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-500 disabled:opacity-50"
                      >
                        {savingPayment ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                        Confirm
                      </button>
                    </div>
                  </fieldset>
                )}

                <div className="space-y-2">
                  {reg.team_members.map((member) => (
                    <div
                      key={member.id}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 min-w-0 ${
                        member.checked_in ? 'bg-green-50 border border-green-100' : 'bg-gray-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-brand-100 text-brand-700 text-[10px] font-bold shrink-0">
                            {member.position}
                          </span>
                          <span className="text-base font-semibold text-gray-900 truncate">{member.name}</span>
                          {member.is_captain && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 font-medium shrink-0">
                              Captain
                            </span>
                          )}
                        </div>
                        {(member.email || member.phone) && (
                          <p className="text-xs text-gray-500 pl-7 truncate">
                            {[member.email, member.phone].filter(Boolean).join(' • ')}
                          </p>
                        )}
                        {waiverEnabled && (
                          <CheckInWaiver name={member.name} acceptedAt={member.waiver_accepted_at}
                            onSign={() => markTeamMemberWaiverSigned(reg.id, member.id)} />
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleTeamMemberCheckIn(reg, member)}
                        disabled={checkingInMemberId === member.id || (!member.checked_in && reg.payment_status !== 'paid')}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold shrink-0 transition-colors disabled:opacity-50 ${
                          member.checked_in
                            ? 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                            : 'bg-green-600 hover:bg-green-500 text-white'
                        }`}
                      >
                        {checkingInMemberId === member.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : member.checked_in ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5" />
                        )}
                        {member.checked_in ? 'Undo' : 'Check In'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Two-Column Layout */}
      {(filteredGolfers.length > 0 || filteredRegistrations.length === 0) && (
      <div className="max-w-6xl mx-auto grid lg:grid-cols-[1fr_380px] gap-4">
        {/* Left: Player List */}
        <div className="space-y-2">
          {filteredGolfers.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              {searchTerm
                ? 'No golfers match your search'
                : activeQueue === 'not_checked_in' && stats.checkedIn === stats.total && stats.total > 0
                ? <span className="flex items-center justify-center gap-2">All golfers checked in! <PartyPopper className="w-5 h-5 text-yellow-500" /></span>
                : 'No golfers in this queue'}
            </div>
          ) : (
            filteredGolfers.map((golfer) => (
              <div
                key={golfer.id}
                onClick={() => { if (!savingPayment) setSelectedGolfer(golfer); }}
                className={`flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-3.5 py-3 sm:p-4 rounded-xl transition-colors cursor-pointer ${getRowStyle(golfer)} ${
                  selectedGolfer?.id === golfer.id ? 'ring-2 ring-brand-500' : ''
                }`}
              >
                <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                    golfer.registration_status === 'waitlist'
                    ? 'bg-purple-100 text-purple-600'
                    : golfer.checked_in_at
                    ? 'bg-green-100 text-green-600'
                    : golfer.payment_status === 'paid'
                    ? 'bg-brand-50 text-brand-600'
                    : 'bg-amber-100 text-amber-600'
                }`}>
                  {golfer.registration_status === 'waitlist' ? (
                    <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : golfer.checked_in_at ? (
                    <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : golfer.payment_status !== 'paid' ? (
                    <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : (
                    <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="font-semibold text-gray-900 text-base truncate">
                      {golfer.name}
                      {golfer.partner_name && (
                        <span className="text-gray-500 font-normal"> &amp; {golfer.partner_name}</span>
                      )}
                    </h3>
                    {golfer.registration_status === 'waitlist' && (
                      <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 flex-shrink-0">Waitlist</span>
                    )}
                    {golfer.is_employee && (
                      <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 flex-shrink-0">
                        <BadgeCheck className="w-3 h-3" />
                        {golfer.employee_number || 'Employee'}
                      </span>
                    )}
                    {golfer.checked_in_at && (
                      <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-green-100 text-green-700 flex-shrink-0">Done</span>
                    )}
                    {golfer.payment_status === 'paid' && !golfer.checked_in_at && (
                      <span className={`text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full flex-shrink-0 ${
                        golfer.payment_type === 'sponsor' ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'
                      }`}>{golfer.payment_type === 'sponsor' ? 'Sponsored' : 'Paid'}</span>
                    )}
                    {golfer.payment_status !== 'paid' && golfer.registration_status !== 'waitlist' && (
                      <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 flex-shrink-0">Unpaid</span>
                    )}
                  </div>
                  <p className="text-gray-500 text-xs sm:text-sm truncate">
                    {golfer.phone} &bull; {golfer.email}
                  </p>
                  {waiverEnabled && (
                    <div>
                      {golfer.partner_name && <p className="text-xs font-medium text-gray-600">{golfer.name}</p>}
                      <CheckInWaiver name={golfer.name} acceptedAt={golfer.waiver_accepted_at}
                        onSign={() => markGolferWaiverSigned(golfer.id)} />
                      {golfer.partner_name && (
                        <div className="mt-2">
                          <p className="text-xs font-medium text-gray-600">{golfer.partner_name}</p>
                          <CheckInWaiver name={golfer.partner_name} acceptedAt={golfer.partner_waiver_accepted_at}
                            onSign={() => markGolferWaiverSigned(golfer.id, true)} />
                        </div>
                      )}
                    </div>
                  )}
                  {golfer.company && <p className="text-gray-400 text-[11px] sm:text-xs truncate">{golfer.company}</p>}
                  {golfer.add_ons_summary && (
                    <div
                      data-testid="checkin-addons-badge"
                      className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-100 border border-amber-200 px-2 py-0.5 text-[11px] sm:text-xs font-semibold text-amber-900"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="truncate">{golfer.add_ons_summary}</span>
                    </div>
                  )}
                  {startingPositionSummary(golfer) && (
                    <div className="mt-1 flex items-start gap-1.5 text-[11px] text-brand-700 sm:text-xs">
                      <Flag className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate">{startingPositionSummary(golfer)?.label}</div>
                        {startingPositionSummary(golfer)?.description && (
                          <div className="truncate text-brand-600/80">{startingPositionSummary(golfer)?.description}</div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {golfer.registration_status === 'waitlist' && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openPromoteModal(golfer); }}
                      disabled={savingPayment}
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm transition-colors flex-shrink-0"
                    >
                      <UserPlus className="w-4 h-4" />
                      Promote, Pay &amp; Check In
                    </button>
                  )}
                  {golfer.registration_status !== 'waitlist' && !golfer.checked_in_at && golfer.payment_status === 'paid' && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); requestCheckIn(golfer); }}
                      disabled={savingPayment || checkingIn === golfer.id}
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold text-sm transition-colors flex-shrink-0 disabled:opacity-50"
                    >
                      {checkingIn === golfer.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                      Check In
                    </button>
                  )}
                  {golfer.registration_status !== 'waitlist' && !golfer.checked_in_at && golfer.payment_status !== 'paid' && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setSelectedGolfer(golfer); setVerifyingPayment(true); }}
                      disabled={savingPayment}
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm transition-colors flex-shrink-0"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Verify Payment
                    </button>
                  )}
                  {golfer.checked_in_at && (
                    <span className="inline-flex sm:hidden items-center gap-1 text-xs font-medium text-gray-500 ml-auto">
                      Details
                      <ChevronRight className="w-4 h-4 text-gray-400" />
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Right: Detail Panel */}
        <div className="hidden lg:block">
          {selectedGolfer ? (
            <div className="sticky top-24 bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
              <div className="p-5 border-b border-gray-200">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-lg font-semibold text-gray-900">{selectedGolfer.name}</h3>
                  <button onClick={() => setSelectedGolfer(null)} disabled={savingPayment} aria-label="Close" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-50">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex gap-2">
                  {selectedGolfer.checked_in_at ? (
                    <span className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">Checked In</span>
                  ) : selectedGolfer.payment_status === 'paid' ? (
                    <span className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">Paid - Ready</span>
                  ) : (
                    <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-700">Payment Pending</span>
                  )}
                </div>
              </div>

              <div className="p-5 space-y-3 text-sm">
                {/* Team Members */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Team Members</p>
                  <div className="bg-gray-50 rounded-lg p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-brand-100 text-brand-700 text-[9px] font-bold flex-shrink-0">1</span>
                      <span className="font-medium text-gray-900 text-sm">{selectedGolfer.name}</span>
                    </div>
                    <p className="text-gray-500 text-xs pl-6">{selectedGolfer.email} &bull; {selectedGolfer.phone}</p>
                  </div>
                  <div className={`rounded-lg p-2.5 ${selectedGolfer.partner_name ? 'bg-gray-50' : 'bg-gray-50/50 border border-dashed border-gray-200'}`}>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-gray-200 text-gray-600 text-[9px] font-bold flex-shrink-0">2</span>
                      <span className={`text-sm ${selectedGolfer.partner_name ? 'font-medium text-gray-900' : 'text-gray-400 italic'}`}>
                        {selectedGolfer.partner_name || 'No partner assigned'}
                      </span>
                    </div>
                    {selectedGolfer.partner_name && (selectedGolfer.partner_email || selectedGolfer.partner_phone) && (
                      <p className="text-gray-500 text-xs pl-6">
                        {[selectedGolfer.partner_email, selectedGolfer.partner_phone].filter(Boolean).join(' \u2022 ')}
                      </p>
                    )}
                  </div>
                </div>

                {selectedGolfer.company && (
                  <div className="flex items-center gap-3">
                    <Building2 className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    <span className="text-gray-700">{selectedGolfer.company}</span>
                  </div>
                )}
                {selectedGolfer.add_ons_summary && (
                  <div
                    data-testid="checkin-addons-badge"
                    className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5"
                  >
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                        Pre-Ordered Add-Ons (Hand at Check-In)
                      </p>
                      <p className="text-sm font-semibold text-amber-950 mt-0.5">
                        {selectedGolfer.add_ons_summary}
                      </p>
                    </div>
                  </div>
                )}
                {startingPositionSummary(selectedGolfer) && (
                  <div className="flex items-start gap-3">
                    <Flag className="mt-0.5 w-4 h-4 text-gray-400 flex-shrink-0" />
                    <div>
                      <p className="text-gray-700">{startingPositionSummary(selectedGolfer)?.label}</p>
                      {startingPositionSummary(selectedGolfer)?.description && (
                        <p className="text-xs text-gray-500">{startingPositionSummary(selectedGolfer)?.description}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Audit Trail */}
                <div className="pt-3 border-t border-gray-200 space-y-2">
                  <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Timeline</p>
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />
                    <span className="text-gray-500 text-xs">Registered: {formatDateTime(selectedGolfer.created_at)}</span>
                  </div>
                  {selectedGolfer.payment_verified_at && (
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                      <span className="text-gray-500 text-xs">
                        Paid: {formatDateTime(selectedGolfer.payment_verified_at)}
                        {selectedGolfer.payment_verified_by_name && ` by ${selectedGolfer.payment_verified_by_name}`}
                      </span>
                    </div>
                  )}
                  {selectedGolfer.checked_in_at && (
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                      <span className="text-gray-500 text-xs">
                        Checked in: {formatDateTime(selectedGolfer.checked_in_at)}
                        {selectedGolfer.checked_in_by_name && ` by ${selectedGolfer.checked_in_by_name}`}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="p-5 border-t border-gray-200 space-y-3">
                {selectedGolfer.registration_status === 'waitlist' && (
                  <button
                    onClick={() => openPromoteModal(selectedGolfer)}
                    disabled={savingPayment}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-purple-600 text-white rounded-xl hover:bg-purple-500 font-semibold"
                  >
                    <UserPlus className="w-5 h-5" />
                    Promote, Pay &amp; Check In
                  </button>
                )}

                {selectedGolfer.registration_status !== 'waitlist' && selectedGolfer.payment_status !== 'paid' && !selectedGolfer.checked_in_at && (
                  <>
                    {verifyingPayment ? (
                      <fieldset disabled={savingPayment} className="min-w-0 space-y-3">
                        <VerifyMethodSelect value={verifyMethod} onChange={setVerifyMethod} className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 text-sm focus:ring-2 focus:ring-brand-500" />
                        <AmountPaidField owed={selectedGolfer.amount_due_cents} typed={verifyAmount} onType={setVerifyAmount} />
                        <textarea
                          value={verifyNotes}
                          onChange={(e) => setVerifyNotes(e.target.value)}
                          placeholder="Optional notes..."
                          rows={2}
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 placeholder-gray-400 text-sm resize-none focus:ring-2 focus:ring-brand-500"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setVerifyingPayment(false); clearVerifyForm(); }}
                            className="flex-1 px-4 py-2 bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200 text-sm disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => handleVerifyPayment(selectedGolfer)}
                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-500 text-sm font-medium disabled:opacity-50"
                          >
                            {savingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                            Confirm
                          </button>
                        </div>
                      </fieldset>
                    ) : (
                      <button
                        onClick={() => setVerifyingPayment(true)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-amber-600 text-white rounded-xl hover:bg-amber-500 font-semibold"
                      >
                        <ShieldCheck className="w-5 h-5" />
                        Verify Payment
                      </button>
                    )}
                  </>
                )}

                {selectedGolfer.registration_status !== 'waitlist' && selectedGolfer.payment_status === 'paid' && !selectedGolfer.checked_in_at && (
                  <button
                    onClick={() => requestCheckIn(selectedGolfer)}
                    disabled={checkingIn === selectedGolfer.id}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-green-600 text-white rounded-xl hover:bg-green-500 font-semibold disabled:opacity-50"
                  >
                    {checkingIn === selectedGolfer.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserCheck className="w-5 h-5" />}
                    Check In Player
                  </button>
                )}

                {selectedGolfer.checked_in_at && (
                  <div className="space-y-3">
                    <div className="text-center text-green-600 py-2">
                      <CheckCircle className="w-8 h-8 mx-auto mb-1" />
                      <p className="font-medium">Already Checked In</p>
                    </div>
                    <button
                      onClick={() => handleUndoCheckIn(selectedGolfer)}
                      disabled={checkingIn === selectedGolfer.id}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-red-200 text-red-600 rounded-xl hover:bg-red-50 font-semibold disabled:opacity-50"
                    >
                      {checkingIn === selectedGolfer.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <RotateCcw className="w-5 h-5" />}
                      Undo Check-In
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="sticky top-24 bg-gray-50 rounded-2xl border border-gray-200 p-8 text-center">
              <Users className="w-12 h-12 text-brand-600 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-gray-700">Select a Player</h3>
              <p className="text-sm text-gray-400 mt-1">Click on a player from the list to view details</p>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Check-In Confirmation Dialog */}
      {confirmingCheckIn && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden">
            <div className="p-6 text-center">
              <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                <UserCheck className="w-7 h-7 text-green-600" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 mb-1">Check In Player</h3>
              <p className="text-gray-600">
                Confirm check-in for <span className="font-semibold">{confirmingCheckIn.name}</span>?
              </p>
              {confirmingCheckIn.partner_name && (
                <p className="text-gray-500 text-sm mt-1">Team: {confirmingCheckIn.name} & {confirmingCheckIn.partner_name}</p>
              )}
              {confirmingCheckIn.add_ons_summary && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Hand Player Add-Ons
                  </p>
                  <p className="text-sm font-semibold text-amber-950 mt-0.5">
                    {confirmingCheckIn.add_ons_summary}
                  </p>
                </div>
              )}
              {startingPositionSummary(confirmingCheckIn) && (
                <>
                  <p className="text-gray-400 text-xs mt-1">{startingPositionSummary(confirmingCheckIn)?.label}</p>
                  {startingPositionSummary(confirmingCheckIn)?.description && (
                    <p className="text-gray-400 text-xs">{startingPositionSummary(confirmingCheckIn)?.description}</p>
                  )}
                </>
              )}
            </div>
            <div className="flex border-t border-gray-200">
              <button
                onClick={() => setConfirmingCheckIn(null)}
                className="flex-1 px-4 py-3.5 text-gray-600 hover:bg-gray-50 font-medium text-base border-r border-gray-200 transition"
              >
                Cancel
              </button>
              <button
                onClick={() => executeCheckIn(confirmingCheckIn)}
                disabled={checkingIn === confirmingCheckIn.id}
                className="flex-1 px-4 py-3.5 text-green-600 hover:bg-green-50 font-semibold text-base disabled:opacity-50 transition"
              >
                {checkingIn === confirmingCheckIn.id ? 'Checking In...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Detail Sheet */}
      {selectedGolfer && (
        <div className="lg:hidden fixed inset-0 z-50 bg-white flex flex-col">
          {/* Header with brand accent */}
          <div className="bg-brand-600 px-4 pt-3 pb-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-white/80 text-sm">Player Details</span>
              <button
                onClick={() => { setSelectedGolfer(null); setVerifyingPayment(false); }}
                disabled={savingPayment}
                aria-label="Close"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <h3 className="text-xl font-bold text-white">
              {selectedGolfer.name}
              {selectedGolfer.partner_name && <span className="font-normal text-white/70"> &amp; {selectedGolfer.partner_name}</span>}
            </h3>
            <div className="flex flex-wrap gap-2 mt-2">
              {selectedGolfer.checked_in_at ? (
                <span className="text-xs px-2.5 py-1 rounded-full bg-white/20 text-white font-medium">Checked In</span>
              ) : selectedGolfer.payment_status === 'paid' ? (
                <span className="text-xs px-2.5 py-1 rounded-full bg-green-400/30 text-white font-medium">Paid - Ready</span>
              ) : (
                <span className="text-xs px-2.5 py-1 rounded-full bg-amber-400/30 text-white font-medium">Payment Pending</span>
              )}
              {startingPositionSummary(selectedGolfer) && (
                <span className="text-xs px-2.5 py-1 rounded-full bg-white/15 text-white font-medium">
                  {startingPositionSummary(selectedGolfer)?.label}
                </span>
              )}
            </div>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Team Members */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Team Members</p>
              <div className="bg-gray-50 rounded-lg p-2.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-brand-100 text-brand-700 text-[9px] font-bold flex-shrink-0">1</span>
                  <span className="font-medium text-gray-900 text-sm">{selectedGolfer.name}</span>
                </div>
                <p className="text-gray-500 text-xs pl-6">{selectedGolfer.email} &bull; {selectedGolfer.phone}</p>
              </div>
              <div className={`rounded-lg p-2.5 ${selectedGolfer.partner_name ? 'bg-gray-50' : 'bg-gray-50/50 border border-dashed border-gray-200'}`}>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-gray-200 text-gray-600 text-[9px] font-bold flex-shrink-0">2</span>
                  <span className={`text-sm ${selectedGolfer.partner_name ? 'font-medium text-gray-900' : 'text-gray-400 italic'}`}>
                    {selectedGolfer.partner_name || 'No partner assigned'}
                  </span>
                </div>
                {selectedGolfer.partner_name && (selectedGolfer.partner_email || selectedGolfer.partner_phone) && (
                  <p className="text-gray-500 text-xs pl-6">
                    {[selectedGolfer.partner_email, selectedGolfer.partner_phone].filter(Boolean).join(' \u2022 ')}
                  </p>
                )}
              </div>
            </div>

            {selectedGolfer.company && (
              <div className="flex items-center gap-3">
                <Building2 className="w-4 h-4 text-gray-400 flex-shrink-0" />
                <span className="text-gray-700 text-sm">{selectedGolfer.company}</span>
              </div>
            )}
            {selectedGolfer.add_ons_summary && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                    Pre-Ordered Add-Ons
                  </p>
                  <p className="text-sm font-semibold text-amber-950 mt-0.5">
                    {selectedGolfer.add_ons_summary}
                  </p>
                </div>
              </div>
            )}

            {startingPositionSummary(selectedGolfer) && (
              <div className="flex items-start gap-3">
                <Flag className="mt-0.5 w-4 h-4 text-gray-400 flex-shrink-0" />
                <div>
                  <p className="text-gray-700 text-sm">{startingPositionSummary(selectedGolfer)?.label}</p>
                  {startingPositionSummary(selectedGolfer)?.description && (
                    <p className="text-xs text-gray-500">{startingPositionSummary(selectedGolfer)?.description}</p>
                  )}
                </div>
              </div>
            )}

            {/* Timeline */}
            <div className="pt-3 border-t border-gray-200 space-y-2">
              <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Timeline</p>
              <div className="flex items-center gap-2">
                <CalendarClock className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />
                <span className="text-gray-500 text-xs">Registered: {formatDateTime(selectedGolfer.created_at)}</span>
              </div>
              {selectedGolfer.payment_verified_at && (
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                  <span className="text-gray-500 text-xs">
                    Paid: {formatDateTime(selectedGolfer.payment_verified_at)}
                    {selectedGolfer.payment_verified_by_name && ` by ${selectedGolfer.payment_verified_by_name}`}
                  </span>
                </div>
              )}
              {selectedGolfer.checked_in_at && (
                <div className="flex items-center gap-2">
                  <UserCheck className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                  <span className="text-gray-500 text-xs">
                    Checked in: {formatDateTime(selectedGolfer.checked_in_at)}
                    {selectedGolfer.checked_in_by_name && ` by ${selectedGolfer.checked_in_by_name}`}
                  </span>
                </div>
              )}
            </div>

            {/* Inline Verify Payment Form */}
            {verifyingPayment && selectedGolfer.payment_status !== 'paid' && (
              <fieldset disabled={savingPayment} className="min-w-0 bg-amber-50 rounded-xl p-4 border border-amber-200 space-y-3">
                <h4 className="font-semibold text-amber-900 text-sm">Verify Payment</h4>
                <VerifyMethodSelect value={verifyMethod} onChange={setVerifyMethod} className="w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-gray-900 text-base focus:ring-2 focus:ring-brand-500" />
                <AmountPaidField owed={selectedGolfer.amount_due_cents} typed={verifyAmount} onType={setVerifyAmount} />
                <textarea
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  placeholder="Optional notes..."
                  rows={2}
                  className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 placeholder-gray-400 text-base resize-none focus:ring-2 focus:ring-brand-500"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => { setVerifyingPayment(false); clearVerifyForm(); }}
                    className="flex-1 px-4 py-2.5 bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200 text-sm font-medium disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleVerifyPayment(selectedGolfer)}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-xl hover:bg-green-500 text-sm font-medium disabled:opacity-50"
                  >
                    {savingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    Confirm
                  </button>
                </div>
              </fieldset>
            )}
          </div>

          {/* Footer Actions */}
          <div className="p-4 pb-8 border-t border-gray-200">
            {selectedGolfer.registration_status === 'waitlist' && (
              <button
                onClick={() => openPromoteModal(selectedGolfer)}
                disabled={savingPayment}
                className="w-full flex items-center justify-center gap-2 px-4 py-3.5 bg-purple-600 text-white rounded-xl font-semibold text-base"
              >
                <UserPlus className="w-5 h-5" />
                Promote, Pay &amp; Check In
              </button>
            )}
            {selectedGolfer.registration_status !== 'waitlist' && !verifyingPayment && selectedGolfer.payment_status !== 'paid' && !selectedGolfer.checked_in_at && (
              <button
                onClick={() => setVerifyingPayment(true)}
                className="w-full flex items-center justify-center gap-2 px-4 py-3.5 bg-amber-600 text-white rounded-xl font-semibold text-base"
              >
                <ShieldCheck className="w-5 h-5" />
                Verify Payment
              </button>
            )}
            {selectedGolfer.registration_status !== 'waitlist' && selectedGolfer.payment_status === 'paid' && !selectedGolfer.checked_in_at && (
              <button
                onClick={() => requestCheckIn(selectedGolfer)}
                disabled={checkingIn === selectedGolfer.id}
                className="w-full flex items-center justify-center gap-2 px-4 py-3.5 bg-green-600 text-white rounded-xl font-semibold disabled:opacity-50 text-base"
              >
                {checkingIn === selectedGolfer.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserCheck className="w-5 h-5" />}
                Check In Player
              </button>
            )}
            {selectedGolfer.checked_in_at && (
              <div className="space-y-3">
                <div className="text-center text-green-600 py-2">
                  <CheckCircle className="w-8 h-8 mx-auto mb-1" />
                  <p className="font-medium">Already Checked In</p>
                </div>
                <button
                  onClick={() => handleUndoCheckIn(selectedGolfer)}
                  disabled={checkingIn === selectedGolfer.id}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3.5 border border-red-200 text-red-600 rounded-xl font-semibold disabled:opacity-50 text-base"
                >
                  {checkingIn === selectedGolfer.id ? <Loader2 className="w-5 h-5 animate-spin" /> : <RotateCcw className="w-5 h-5" />}
                  Undo Check-In
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Atomic Promote, Pay & Check-In Modal */}
      {promotingGolfer && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70] p-4"
          onClick={() => !submittingPromote && setPromotingGolfer(null)}
        >
          <form
            onSubmit={handlePromoteAndCheckIn}
            className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-purple-600" />
                <h3 className="text-lg font-semibold text-gray-900">Promote, Pay &amp; Check In</h3>
              </div>
              <button
                type="button"
                onClick={() => setPromotingGolfer(null)}
                disabled={submittingPromote}
                className="p-1 text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-purple-50 border border-purple-200 p-3.5">
                <p className="font-semibold text-gray-900">{promotingGolfer.name}</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {promotingGolfer.email} &bull; {promotingGolfer.phone}
                </p>
                {promotingGolfer.is_employee && (
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-700">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    Employee Rate ({promotingGolfer.employee_number || 'Verified'})
                  </span>
                )}
              </div>

              {promotingGolfer.payment_status === 'paid' ? (
                <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                  <CheckCircle className="w-4 h-4 text-green-600 shrink-0" />
                  <span>
                    Payment is already recorded. This will promote and check in without altering payment details.
                  </span>
                </div>
              ) : (
                <label className="flex items-center gap-3 rounded-xl border border-gray-200 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promoteMarkPaid}
                    onChange={(e) => setPromoteMarkPaid(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 accent-purple-600"
                  />
                  <div>
                    <span className="text-sm font-medium text-gray-900">Record payment now</span>
                    <p className="text-xs text-gray-500">
                      Atomically promotes from waitlist, marks paid, and checks in.
                    </p>
                  </div>
                </label>
              )}

              {promotingGolfer.payment_status !== 'paid' && promoteMarkPaid && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="promote-payment-method" className="block text-xs font-medium text-gray-700 mb-1">
                        Payment Method
                      </label>
                      <select
                        id="promote-payment-method"
                        value={promoteMethod}
                        onChange={(e) => setPromoteMethod(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 text-sm focus:ring-2 focus:ring-purple-500"
                      >
                        <option value="cash">Cash</option>
                        <option value="check">Check</option>
                        <option value="credit">Credit Card</option>
                        <option value="swipe_simple_confirmed">SwipeSimple</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="promote-payment-amount" className="block text-xs font-medium text-gray-700 mb-1">
                        Amount (USD)
                      </label>
                      <input
                        id="promote-payment-amount"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={amountShown(promoteAmount, promotingGolfer.amount_due_cents)}
                        onChange={(e) => setPromoteAmount(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 text-sm focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="promote-receipt-number" className="block text-xs font-medium text-gray-700 mb-1">
                      Receipt Number (optional)
                    </label>
                    <input
                      id="promote-receipt-number"
                      type="text"
                      value={promoteReceipt}
                      onChange={(e) => setPromoteReceipt(e.target.value)}
                      placeholder="e.g. RCPT-104"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 text-sm focus:ring-2 focus:ring-purple-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="promote-payment-notes" className="block text-xs font-medium text-gray-700 mb-1">
                      Notes (optional)
                    </label>
                    <textarea
                      id="promote-payment-notes"
                      value={promoteNotes}
                      onChange={(e) => setPromoteNotes(e.target.value)}
                      rows={2}
                      placeholder="Optional check-in payment notes..."
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-gray-900 text-sm resize-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-gray-200 flex gap-3">
              <button
                type="button"
                onClick={() => setPromotingGolfer(null)}
                disabled={submittingPromote}
                className="flex-1 px-4 py-2.5 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPromote}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 text-white rounded-xl hover:bg-purple-500 text-sm font-semibold disabled:opacity-50"
              >
                {submittingPromote ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                {promoteMarkPaid ? 'Promote, Pay & Check In' : 'Promote & Check In'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Footer */}
      <footer className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3 lg:hidden">
        <div className="max-w-6xl mx-auto flex justify-between text-sm text-gray-500">
          <span>Showing {filteredGolfers.length} of {golfers.length} golfers</span>
          <span>Auto-refreshes every 30s</span>
        </div>
      </footer>
    </div>
  );
};
