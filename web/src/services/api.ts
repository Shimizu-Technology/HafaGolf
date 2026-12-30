import type { FeatureKey, FeatureMap, OrganizationFeaturesResponse } from '../utils/features';

// API configuration
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

// Organization types
export interface OrganizationDomain {
  id: string;
  hostname: string;
  is_primary: boolean;
  verified_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  description?: string;
  logo_url?: string;
  reversed_logo_url?: string | null;
  show_homepage_sponsors?: boolean;
  primary_color?: string;
  secondary_color?: string;
  accent_color?: string;
  banner_url?: string;
  contact_email?: string;
  contact_phone?: string;
  website_url?: string;
  brand_kit?: {
    primary_color?: string;
    secondary_color?: string;
    accent_color?: string;
    logo_url?: string;
    banner_url?: string;
  };
  primary_host?: string | null;
  payment_mode?: OrgPaymentMode;
  processor_provider?: PaymentProcessorProvider;
  domains?: OrganizationDomain[];
  offseason_enabled?: boolean;
  offseason_title?: string | null;
  offseason_message?: string | null;
  offseason_cta_label?: string | null;
  offseason_cta_url?: string | null;
  features?: FeatureMap;
  feature_overrides?: FeatureMap;
  subscription_status?: string;
  tournament_count?: number;
  admin_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ResolvedTenant {
  host: string | null;
  resolved_by: 'domain' | 'slug' | 'local_default';
  organization: Organization;
}

// Sponsor types
export interface Sponsor {
  id: number;
  name: string;
  tier: 'title' | 'platinum' | 'gold' | 'silver' | 'bronze' | 'hole';
  tier_display: string;
  logo_url?: string;
  website_url?: string;
  description?: string;
  course_key?: string | null;
  course_name?: string | null;
  hole_number?: number;
  display_label?: string;
  major: boolean;
}

export interface CourseConfig {
  key: string;
  name: string;
  hole_count: number;
}

export interface SponsorTier {
  key: string;
  label: string;
  sort_order: number;
}

export type CapacityUnit = 'players' | 'teams';

export interface CapacitySummary {
  capacity_unit: CapacityUnit;
  team_size: number;
  allow_partial_teams: boolean;
  max_capacity: number | null;
  reserved_slots: number;
  sponsor_reserved_slots: number;
  sponsor_reserved: number;
  effective_reserved: number;
  public_capacity: number | null;
  confirmed_units: number;
  public_confirmed_units: number;
  sponsor_confirmed_units: number;
  waitlist_units: number;
  confirmed_registrations_count: number;
  confirmed_players_count: number;
  waitlist_registrations_count: number;
  waitlist_players_count: number;
  remaining: number | null;
  public_remaining: number | null;
  at_capacity: boolean;
  public_at_capacity: boolean;
}

export interface TeamMember {
  id: number;
  organization_id: string;
  tournament_id: number;
  registration_id: number;
  sponsor_slot_id: number | null;
  position: number;
  is_captain: boolean;
  name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  company: string | null;
  address: string | null;
  tshirt_size: string | null;
  handicap: number | null;
  is_employee: boolean;
  employee_number_record_id: number | null;
  waiver_accepted_at: string | null;
  waiver_signed: boolean;
  checked_in_at: string | null;
  checked_in: boolean;
  checked_in_by_id: number | null;
  checked_in_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface Registration {
  id: number;
  organization_id: string;
  tournament_id: number;
  group_id: number | null;
  sponsor_id: number | null;
  golfer_id: number | null;
  team_name: string | null;
  display_team_name: string;
  team_category: string | null;
  registration_source: 'public' | 'admin' | 'sponsor' | 'walk_in';
  registration_status: 'confirmed' | 'waitlist' | 'pending' | 'cancelled';
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  company: string | null;
  notes: string | null;
  payment_type: string | null;
  payment_status: 'unpaid' | 'pending' | 'paid' | 'refunded' | null;
  payment_method: string | null;
  payment_amount_cents: number | null;
  /** What the team owes, extras included. Null when nothing says. An older API doesn't send it. */
  amount_due_cents?: number | null;
  booked_amount_cents?: number;
  payment_timing?: 'pre_paid' | 'day_of' | null;
  payment_channel?: string | null;
  expected_entry_fee_cents?: number | null;
  is_employee?: boolean;
  employee_number?: string | null;
  paid_at: string | null;
  payment_verified_at: string | null;
  payment_verified_by_id: number | null;
  payment_verified_by_name: string | null;
  payment_token: string | null;
  receipt_number: string | null;
  payment_notes: string | null;
  stripe_card_brand: string | null;
  stripe_card_last4: string | null;
  stripe_account_origin: string | null;
  refund_amount_cents: number | null;
  refund_reason: string | null;
  refunded_at: string | null;
  raffle_tickets_requested: number;
  raffle_bundle_label: string | null;
  add_ons_summary?: string | null;
  add_ons_total_cents?: number;
  add_ons?: GolferAddOnItem[];
  player_count: number;
  checked_in_count: number;
  all_checked_in: boolean;
  partially_checked_in: boolean;
  starting_position_label: string | null;
  starting_hole_description: string | null;
  team_members: TeamMember[];
  created_at: string;
  updated_at: string;
}

export interface CreateRegistrationTeamMemberInput {
  name: string;
  email?: string;
  phone?: string;
  mobile?: string;
  company?: string;
  tshirt_size?: string;
  handicap?: number | null;
  position?: number;
  is_captain?: boolean;
  waiver_accepted?: boolean;
}

export interface CreateRegistrationPayload {
  registration: {
    team_name?: string;
    team_category?: string;
    contact_name?: string;
    contact_email?: string;
    contact_phone?: string;
    company?: string;
    notes?: string;
    payment_type?: 'stripe' | 'pay_on_day' | 'swipe_simple' | 'walk_in' | 'offline';
    raffle_tickets_requested?: number;
    raffle_bundle_label?: string;
    team_members: CreateRegistrationTeamMemberInput[];
  };
  waiver_accepted?: boolean;
  is_employee?: boolean;
  employee_number?: string;
  organization_slug?: string;
  add_ons?: Array<{ add_on_id: number; quantity: number }>;
  /** What the golfer agreed to. If it is no longer true the API saves nothing and answers 409. */
  entry_for?: 'field' | 'waitlist';
  expected_total_cents?: number;
}

export interface CreateRegistrationResponse {
  /** What checkout will charge. Missing from an older API, which may work it out again. */
  amount_due_cents?: number;
  registration: Registration;
  capacity_summary: CapacitySummary;
  message: string;
}

export interface RegistrationQuote {
  entry_fee_cents: number;
  add_ons_total_cents: number;
  total_cents: number;
}

/** The body of a 409 from sign-up: what would have been saved instead. */
export interface RegistrationConflict {
  code: 'spot_available' | 'waitlist_only' | 'total_changed';
  quote: RegistrationQuote;
  capacity_summary: CapacitySummary;
}

/** The parts of a saved entry the sign-up page needs. No contact details. */
export type SavedEntry = Pick<Registration, 'id' | 'registration_status' | 'payment_status' | 'payment_amount_cents' | 'payment_token' | 'display_team_name'>
  & Partial<Pick<Registration, 'contact_name' | 'contact_email' | 'contact_phone' | 'add_ons_summary'>>
  & { team_members?: Array<{ name: string; position: number }>; amount_due_cents?: number };

/** `checking`: a payment was started and nobody has confirmed whether it went through. */
export type SavedEntryState = 'unpaid' | 'checking' | 'paid' | 'waitlist' | 'closed' | 'cancelled';

/** An answer from the API that wasn't a success, with its status and body. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
  }
}

// Types for API responses
export interface StoryPhoto {
  url: string;
  caption?: string | null;
}

export interface Tournament {
  id: number;
  name: string;
  slug: string;
  year: number;
  edition: string | null;
  event_type: 'golf_tournament' | 'gala';
  status: 'draft' | 'open' | 'closed' | 'in_progress' | 'completed' | 'archived';
  event_date: string | null;
  registration_time: string | null;
  start_time: string | null;
  location_name: string | null;
  location_address: string | null;
  max_capacity: number;
  reserved_slots: number;
  entry_fee: number;
  entry_fee_dollars: number;
  organization_id?: string;
  organization_slug?: string;
  format_name: string | null;
  fee_includes: string | null;
  tournament_info?: string | null;
  checks_payable_to: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email?: string | null;
  registration_open: boolean;
  registration_opens_at?: string | null;
  /** The organizer has not confirmed this yet. Online registration can't open while either is on. */
  tentative_date?: boolean;
  tentative_price?: boolean;
  can_register: boolean;
  confirmed_count: number;
  public_confirmed_count: number;
  sponsor_confirmed_count: number;
  sponsor_reserved_teams: number;
  waitlist_count: number;
  capacity_remaining: number;
  at_capacity: boolean;
  public_capacity: number;
  public_capacity_remaining: number;
  public_at_capacity: boolean;
  checked_in_count: number;
  paid_count: number;
  pending_payment_count: number;
  revenue?: number;
  /** Paid as a comp: entries, and no money. */
  comp_count?: number;
  display_name: string;
  short_name: string;
  created_at: string;
  updated_at: string;
  
  // Tournament configuration (Phase 2)
  tournament_format?: 'scramble' | 'stroke' | 'stableford' | 'best_ball' | 'match' | 'captain_choice' | 'custom';
  scoring_type?: 'gross' | 'net' | 'both' | 'stableford';
  team_size?: number;
  capacity_unit?: CapacityUnit;
  team_categories?: string[];
  capacity_summary?: CapacitySummary;
  teams_per_start_position?: number;
  start_positions_per_hole?: number;
  players_per_start_position?: number;
  teams_per_hole?: number;
  players_per_hole?: number;
  allow_partial_teams?: boolean;
  handicap_required?: boolean;
  handicap_max?: number;
  
  // Flights
  use_flights?: boolean;
  flights_config?: Record<string, unknown>;
  
  // Pricing
  early_bird_fee?: number;
  early_bird_fee_dollars?: number;
  early_bird_deadline?: string;
  early_bird_active?: boolean;
  current_fee?: number;
  current_fee_dollars?: number;
  
  // Registration
  registration_deadline?: string;
  waitlist_enabled?: boolean;
  waitlist_max?: number;
  
  // Payment
  payment_instructions?: string;
  allow_cash?: boolean;
  allow_check?: boolean;
  allow_card?: boolean;
  payment_mode?: OrgPaymentMode;
  processor_provider?: PaymentProcessorProvider;
  external_checkout_configured?: boolean;
  banner_url_override?: string | null;
  logo_url_override?: string | null;
  primary_color_override?: string | null;
  accent_color_override?: string | null;
  signature_image_url_override?: string | null;
  commemorative_banner_url?: string | null;
  tribute_title?: string | null;
  tribute_subtitle?: string | null;
  story_photos?: StoryPhoto[];
  waiver_enabled?: boolean;
  waiver_text?: string | null;
  show_public_sponsors?: boolean;
  sponsor_wall_title?: string | null;
  public_listed?: boolean;
  directory_listed?: boolean;
  allow_sponsor_check_invoice?: boolean;
  theme_preset?: 'default-clean' | 'charity-bright' | 'memorial-formal' | 'crest-classic' | 'classic' | 'premium' | 'minimal' | 'event';
  use_org_branding?: boolean;
  homepage_config?: import('../utils/homepageConfig').HomepageConfig;
  
  // Schedule
  check_in_time?: string;
  event_schedule?: string | null;
  shotgun_start?: boolean;
  tee_times_enabled?: boolean;
  tee_time_interval_minutes?: number;
  total_holes?: number | null;
  
  // Sponsors (public display)
  sponsors?: Sponsor[];

  // SwipeSimple / walk-in settings
  swipe_simple_url?: string;
  walkin_swipe_simple_url?: string;
  entry_fee_display?: string | null;
  formatted_entry_fee_display?: string | null;
  walkin_fee?: number;
  walkin_registration_open?: boolean;

  // Raffle settings
  raffle_enabled?: boolean;
  raffle_description?: string;
  raffle_draw_time?: string;
  raffle_auto_draw?: boolean;
  sponsor_edit_deadline?: string | null;
  raffle_ticket_price_cents?: number;
  raffle_hold_winner_on_screen?: boolean;
  raffle_include_with_registration?: boolean;
  raffle_bundles?: { quantity: number; price_cents: number; label: string }[];
  course_configs?: CourseConfig[];
  sponsor_tiers?: SponsorTier[];
  tax_receipt_enabled?: boolean;
  tax_org_name?: string | null;
  tax_org_ein?: string | null;
  fmv_per_player_cents?: number;
  tax_receipt_disclaimer?: string | null;
  features?: FeatureMap;
  feature_overrides?: FeatureMap;

  // Legacy compatibility fields (optional)
  employee_entry_fee?: number;
  employee_entry_fee_dollars?: number;
  employee_numbers_count?: number;
  hole_pars?: Record<string, number>;
  registration_count?: number;
}

export interface CloneTournamentParams {
  name?: string;
  year?: number;
  edition?: string | null;
  event_date?: string | null;
  copy_sponsor_shells?: boolean;
  copy_raffle_prizes?: boolean;
  target_organization_id?: string | null;
}

export interface CloneTournamentMetadata {
  mode: 'same_org' | 'cross_org_template';
  source_tournament_id: number;
  source_organization_id: string;
  target_organization_id: string;
  requires_payment_url_review: boolean;
  copied_sponsor_shells_count: number;
  copied_raffle_prizes_count: number;
}

export interface CloneTournamentResponse {
  tournament: Tournament;
  clone_warnings: string[];
  clone_metadata: CloneTournamentMetadata;
}

export interface Golfer {
  id: number;
  tournament_id: number;
  name: string;
  last_name: string | null;
  company: string | null;
  address: string | null;
  phone: string;
  mobile: string | null;
  email: string;
  payment_type: 'stripe' | 'pay_on_day' | 'swipe_simple' | 'walk_in' | 'sponsor';
  payment_status: 'paid' | 'unpaid' | 'pending' | 'refunded';
  waiver_accepted_at: string | null;
  waiver_signed: boolean;
  checked_in_at: string | null;
  registration_status: 'confirmed' | 'waitlist' | 'cancelled' | 'pending';
  group_id: number | null;
  starting_course_key: string | null;
  starting_course_name: string | null;
  hole_number: number | null;
  position: number | null;
  notes: string | null;
  payment_method: string | null;
  receipt_number: string | null;
  payment_notes: string | null;
  created_at: string;
  updated_at: string;
  group_position_label: string | null;
  starting_position_label: string | null;
  hole_position_label: string | null;
  starting_hole_description?: string | null;
  checked_in: boolean;
  group?: Group | null;
  // Refund/cancel fields
  stripe_card_brand: string | null;
  stripe_card_last4: string | null;
  payment_amount_cents: number | null;
  stripe_refund_id: string | null;
  refund_amount_cents: number | null;
  refund_reason: string | null;
  refunded_at: string | null;
  refunded_by_name: string | null;
  can_refund: boolean;
  can_cancel: boolean;
  cancelled: boolean;
  refunded: boolean;
  formatted_payment_timestamp: string | null;
  // Payment timing fields
  paid_at: string | null;
  payment_timing: 'day_of' | 'pre_paid' | null;
  payment_channel: 'stripe_online' | 'credit_venue' | 'cash' | 'check' | 'comp' | null;
  // Employee fields
  is_employee: boolean;
  employee_number: string | null;
  employee_number_record_id?: number | null;
  expected_entry_fee_cents?: number | null;
  /** What the entry owes, extras included. Null when it is paid and the reader can't see finances. An older API doesn't send it. */
  amount_due_cents?: number | null;
  /** Paid by card online, on the golfer or the linked team. Only the event page's list says so. */
  card_charged?: boolean;
  /** The server can give that card payment back. False when only the linked team has the card. */
  card_refundable?: boolean;
  /** What every report counts for a paid entry. */
  booked_amount_cents?: number;
  // Payment link
  payment_token: string | null;
  /** On the event page's rows: the page behind the link would ask this golfer to pay. */
  can_send_payment_link?: boolean;
  // Sponsor fields
  sponsor_id: number | null;
  sponsor_name: string | null;
  sponsor_display_name: string | null;
  // Team fields
  partner_name: string | null;
  partner_waiver_accepted_at?: string | null;
  partner_email: string | null;
  partner_phone: string | null;
  team_name?: string | null;
  team_category: string | null;
  registration_source: 'admin' | 'public' | null;
  // Verification fields
  payment_verified_at: string | null;
  payment_verified_by_name: string | null;
  checked_in_by_name: string | null;
  // Registration add-ons
  add_ons_summary?: string | null;
  add_ons_total_cents?: number;
  add_ons?: GolferAddOnItem[];
}

export interface PaymentReportSummary {
  registration_revenue_cents: number;
  raffle_revenue_cents: number;
  total_revenue_cents: number;
  /** Without the comps. An older API counted them here and didn't send their own count. */
  registration_paid_count: number;
  registration_comp_count?: number;
  registration_pending_count: number;
  sponsored_registration_count: number;
  raffle_paid_ticket_count: number;
  raffle_purchased_ticket_count: number;
  raffle_complimentary_ticket_count: number;
  raffle_pending_ticket_count: number;
  raffle_voided_ticket_count: number;
  raffle_winner_count: number;
  raffle_pending_revenue_cents: number;
  refunded_registration_amount_cents: number;
}

export interface RegistrationPaymentReportRow {
  id: number;
  type: 'registration' | 'team';
  name: string;
  partner_name: string | null;
  email: string;
  phone: string | null;
  company: string | null;
  registration_status: string;
  payment_status: string;
  payment_type: string;
  payment_method: string | null;
  payment_method_label: string | null;
  amount_cents: number;
  paid_at: string | null;
  verified_at: string | null;
  verified_by_name: string | null;
  receipt_number: string | null;
  payment_notes: string | null;
  source: string | null;
  created_at: string | null;
  refund_amount_cents: number | null;
  refunded_at: string | null;
  refund_reason: string | null;
}

export interface SponsoredRegistrationReportRow {
  id: number;
  type: 'sponsored_registration';
  name: string;
  partner_name: string | null;
  sponsor_name: string | null;
  registration_status: string;
  payment_status: string;
  operationally_cleared: boolean;
  source: string | null;
  created_at: string | null;
  notes: string | null;
}

export interface RaffleSaleReportRow {
  id: number;
  type: 'raffle';
  ticket_number: string;
  purchaser_name: string | null;
  purchaser_email: string | null;
  purchaser_phone: string | null;
  golfer_id: number | null;
  golfer_name: string | null;
  payment_status: string;
  payment_method: string | null;
  payment_method_label: string | null;
  amount_cents: number;
  complimentary: boolean;
  included_with_registration: boolean;
  purchased_at: string | null;
  created_at: string | null;
  sold_by_name: string | null;
  receipt_number: string | null;
  payment_notes: string | null;
  is_winner: boolean;
  prize_won: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

export interface RaffleSaleGroupReportRow {
  id: number | string;
  type: 'raffle_sale_group';
  source: 'recorded_batch' | 'inferred';
  purchaser_name: string | null;
  purchaser_email: string | null;
  purchaser_phone: string | null;
  linked_registration_names: string[];
  payment_status: string;
  payment_method: string | null;
  payment_method_label: string | null;
  ticket_count: number;
  ticket_numbers: string[];
  ticket_range: string;
  amount_cents: number;
  bundle_label: string;
  average_ticket_cents: number;
  purchased_at: string | null;
  sold_by_name: string | null;
  receipt_number: string | null;
  payment_notes: string | null;
}

export interface CombinedLedgerReportRow {
  type: 'registration' | 'registration_refund' | 'raffle';
  name: string;
  detail: string;
  payment_status: string;
  payment_method: string | null;
  amount_cents: number;
  paid_at: string | null;
  reference: string | null;
  notes: string | null;
}

export interface PaymentReport {
  tournament: {
    id: number;
    name: string;
    event_date: string | null;
    entry_fee_cents: number | null;
  };
  summary: PaymentReportSummary;
  registration_payments: RegistrationPaymentReportRow[];
  sponsored_registrations: SponsoredRegistrationReportRow[];
  raffle_sale_groups: RaffleSaleGroupReportRow[];
  raffle_sales: RaffleSaleReportRow[];
  combined_ledger: CombinedLedgerReportRow[];
}

export interface Group {
  id: number;
  tournament_id: number;
  group_number: number;
  starting_course_key: string | null;
  starting_course_name: string | null;
  hole_number: number | null;
  created_at: string;
  updated_at: string;
  golfer_count: number;
  player_count: number;
  max_golfers: number;
  is_full: boolean;
  starting_position_label: string | null;
  hole_position_label: string | null;
  starting_hole_description?: string | null;
  golfers?: Golfer[];
}

export interface AutoAssignResult {
  message: string;
  assigned_count: number;
  failed_count: number;
  failures: Array<{
    golfer_id: number;
    name: string | null;
    errors: string[];
  }>;
}

export interface EmployeeNumber {
  id: number;
  tournament_id: number;
  employee_name: string | null;
  used: boolean;
  used_by_golfer_id: number | null;
  used_by_golfer_name: string | null;
  display_name: string;
  status: string;
  created_at: string;
}

export interface Admin {
  id: number;
  clerk_id: string | null;
  name: string | null;
  email: string;
  role: 'super_admin' | 'admin' | 'org_admin' | 'tournament_admin' | null;
  is_super_admin: boolean;
  org_role:
    | 'admin'
    | 'org_admin'
    | 'coordinator'
    | 'checkin_volunteer'
    | 'raffle_volunteer'
    | 'scoring_marshal'
    | 'volunteer'
    | 'member'
    | null;
  org_role_label?: string | null;
  capabilities?: Record<string, boolean>;
  scoped_tournament_ids?: number[];
  station_mode?: 'checkin' | 'raffle' | 'scoring' | null;
}

export interface ActivityLog {
  id: number;
  tournament_id: number | null;
  action: string;
  target_type: string | null;
  target_id: number | null;
  target_name: string | null;
  details: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  admin_name: string;
  admin_email: string | null;
}

export interface ActivityLogSummary {
  tournament_id: number | null;
  tournament_name: string | null;
  today_count: number;
  total_count: number;
  by_action: Record<string, number>;
  by_admin: Record<string, number>;
  daily_activity: Record<string, number>;
}

export type OrgPaymentMode = 'external_link' | 'platform_collect' | 'client_processor' | 'offline';
export type PaymentProcessorProvider = 'stripe' | 'swipesimple' | 'paypal' | 'worldpay_cardpointe' | 'none';

export interface OrganizationPaymentConfig {
  id: string | null;
  organization_id: string;
  payment_mode: OrgPaymentMode;
  processor_provider: PaymentProcessorProvider;
  test_mode: boolean;
  effective_test_mode: boolean;
  has_public_key: boolean;
  has_secret_key: boolean;
  has_webhook_secret: boolean;
  masked_public_key: string | null;
  webhook_url: string | null;
  external_checkout_url: string | null;
  external_walkin_url: string | null;
  external_donation_url: string | null;
  platform_fee_flat_cents: number;
  platform_fee_per_registrant_cents: number;
  platform_fee_cap_cents: number | null;
  payout_payee_name: string | null;
  payout_bank_name: string | null;
  payout_notes: string | null;
  stripe_configured: boolean;
  updated_at: string | null;
}

export interface OrganizationPaymentConfigResponse {
  payment_config: OrganizationPaymentConfig;
  can_edit_platform_fees: boolean;
}

export interface UpdateOrganizationPaymentConfigInput {
  payment_mode?: OrgPaymentMode;
  processor_provider?: PaymentProcessorProvider;
  test_mode?: boolean;
  public_key?: string;
  secret_key?: string;
  webhook_secret?: string;
  clear_public_key?: boolean;
  clear_secret_key?: boolean;
  clear_webhook_secret?: boolean;
  external_checkout_url?: string | null;
  external_walkin_url?: string | null;
  external_donation_url?: string | null;
  platform_fee_flat_cents?: number;
  platform_fee_per_registrant_cents?: number;
  platform_fee_cap_cents?: number | null;
  payout_payee_name?: string | null;
  payout_bank_name?: string | null;
  payout_notes?: string | null;
}

export interface CheckoutSession {
  /** Missing when there was nothing to pay: then `settled` is true. */
  checkout_url?: string;
  session_id?: string;
  settled?: boolean;
  golfer_id?: number;
  registration_id?: number;
  test_mode?: boolean;
}

export interface PaymentConfirmation {
  success: boolean;
  golfer?: Golfer;
  registration?: Registration;
  tournament?: Tournament;
  tournament_slug?: string;
  test_mode?: boolean;
  /** A second payment for an entry that was already paid. */
  extra_payment?: boolean;
  message: string;
}

/** What the page behind an emailed payment link shows. An older API leaves out `state` and `pay_with`. */
export interface PaymentLink {
  golfer: { id: number; name: string; registration_status: string };
  tournament: {
    id: number; name: string; slug?: string; event_date: string | null; location_name?: string | null;
    status?: string; tentative_date?: boolean; tentative_price?: boolean;
    contact_name?: string | null; contact_phone?: string | null; contact_email?: string | null;
  };
  state?: 'unpaid' | 'checking' | 'paid' | 'closed' | 'cancelled' | 'waitlist';
  pay_with?: 'card' | 'outside_page' | 'organizer';
  entry_fee_cents: number;
  amount_lines?: Array<{ kind: 'entry' | 'extra'; name: string; quantity: number; total_cents: number }>;
}

/** A payment the organizer has to look at. */
export interface PaymentToCheck {
  id: number | null;
  state: 'outside' | 'unreadable' | 'processing' | 'still_open' | 'review';
  golfer_id: number | null;
  registration_id: number | null;
  name: string;
  amount_cents: number | null;
  started_at: string | null;
  page_closes_at: string | null;
  problem: string | null;
  review_reason: 'second_payment' | 'paid_after_cancel' | 'paid_on_waitlist' | 'amount_differs' | 'entry_removed' | null;
  agreed_cents: number | null;
  paid_cents: number | null;
  paid_at: string | null;
  payment_reference: string | null;
}

export interface PaymentCheckResult {
  result: string;
  message: string;
  payments: PaymentToCheck[];
}

export interface RegistrationStatus {
  tournament_id: number;
  // Total capacity (for admin reference)
  max_capacity: number;
  confirmed_count: number;
  waitlist_count: number;
  capacity_remaining: number;
  at_capacity: boolean;
  // Public-facing capacity (excludes reserved slots)
  reserved_slots: number;
  public_capacity: number;
  public_capacity_remaining: number;
  public_at_capacity: boolean;
  registration_open: boolean;
  entry_fee_cents: number;
  entry_fee_dollars: number;
  // Employee discount
  employee_entry_fee_cents: number;
  employee_entry_fee_dollars: number;
  employee_discount_available: boolean;
  // Tournament configuration
  tournament_year: number | string;
  tournament_edition: string;
  tournament_title: string;
  tournament_name: string;
  event_date: string;
  registration_time: string;
  start_time: string;
  location_name: string;
  location_address: string;
  format_name: string;
  tournament_info?: string | null;
  // Stripe configuration
  stripe_configured: boolean;
  stripe_public_key: string | null;
  payment_mode: string;
  fee_includes: string;
  checks_payable_to: string;
  contact_name: string;
  contact_phone: string;
}

export interface GolferStats {
  tournament_id: number;
  tournament_name: string;
  total: number;
  confirmed: number;
  waitlist: number;
  paid: number;
  unpaid: number;
  checked_in: number;
  not_checked_in: number;
  assigned_to_groups: number;
  unassigned: number;
  max_capacity: number;
  reserved_slots: number;
  public_capacity: number;
  capacity_remaining: number;
  at_capacity: boolean;
  entry_fee_cents: number;
  entry_fee_dollars: number;
  employee_entry_fee_cents: number;
  employee_entry_fee_dollars: number;
}

export interface PaginationMeta {
  current_page: number;
  total_pages: number;
  total_count: number;
  per_page: number;
}

export interface EmployeeNumberRecord {
  id: number;
  organization_id: string;
  tournament_id: number;
  employee_number: string;
  employee_name: string | null;
  used: boolean;
  used_by_golfer_id: number | null;
  used_by_golfer_name: string | null;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeNumberStats {
  total: number;
  used: number;
  available: number;
}

export interface EmployeeNumberValidationResponse {
  valid: boolean;
  available: boolean;
  employee_number?: string;
  employee_name?: string | null;
  employee_entry_fee_cents?: number | null;
  message?: string;
  error?: string;
}

export interface EmployeeNumbersListResponse {
  employee_numbers: EmployeeNumberRecord[];
  stats: EmployeeNumberStats;
}

export interface BulkCreateEmployeeNumbersResponse {
  created: number;
  skipped: number;
  errors: string[];
  employee_numbers: EmployeeNumberRecord[];
  stats: EmployeeNumberStats;
}

// API client class
export class ApiClient {
  private getAuthToken: (() => Promise<string | null>) | null = null;
  private currentTournamentId: number | null = null;
  private userEmail: string | null = null;

  setAuthTokenGetter(getter: (() => Promise<string | null>) | null) {
    this.getAuthToken = getter;
  }

  setUserEmail(email: string | null) {
    this.userEmail = email;
  }

  async getWebSocketToken(): Promise<string | null> {
    if (!this.getAuthToken) return null;
    try {
      return await this.getAuthToken();
    } catch {
      return null;
    }
  }

  // Tournament context management
  setCurrentTournament(tournamentId: number | null) {
    this.currentTournamentId = tournamentId;
  }

  getCurrentTournamentId(): number | null {
    return this.currentTournamentId;
  }

  private async getHeaders(authenticated = true): Promise<HeadersInit> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (typeof window !== 'undefined' && window.location?.hostname) {
      headers['X-Tenant-Host'] = window.location.hostname;
    }

    if (authenticated && this.getAuthToken) {
      const token = await this.getAuthToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    return headers;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    authenticated = true
  ): Promise<T> {
    const headers = await this.getHeaders(authenticated);
    
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        ...headers,
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      // Handle different error formats from the API
      const errorMessage = 
        error.errors?.[0] ||  // Rails array format: { errors: ["message"] }
        error.error ||        // Single error format: { error: "message" }
        error.message ||      // Generic format: { message: "message" }
        'Request failed';
      throw new ApiError(errorMessage, response.status, error);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return {} as T;
    }

    return response.json();
  }

  private async requestWithToken<T>(
    endpoint: string,
    token: string,
    options: RequestInit = {}
  ): Promise<T> {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      const errorMessage =
        error.errors?.[0] ||
        error.error ||
        error.message ||
        'Request failed';
      throw new Error(errorMessage);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json();
  }

  // Tournament endpoints
  async getTournaments(params?: { status?: string }): Promise<Tournament[]> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    const query = searchParams.toString();
    return this.request(`/api/v1/tournaments${query ? `?${query}` : ''}`);
  }

  async getCurrentTournament(): Promise<Tournament> {
    return this.request('/api/v1/tournaments/current', {}, false);
  }

  async getTournament(id: number): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}`);
  }

  async createTournament(data: Partial<Tournament>): Promise<Tournament> {
    return this.request('/api/v1/tournaments', {
      method: 'POST',
      body: JSON.stringify({ tournament: data }),
    });
  }

  async updateTournament(id: number, data: Partial<Tournament>): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ tournament: data }),
    });
  }

  async deleteTournament(id: number): Promise<void> {
    return this.request(`/api/v1/tournaments/${id}`, {
      method: 'DELETE',
    });
  }

  async archiveTournament(id: number): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}/archive`, {
      method: 'POST',
    });
  }

  async cloneTournament(
    id: number,
    params: CloneTournamentParams = {}
  ): Promise<CloneTournamentResponse> {
    return this.request(`/api/v1/tournaments/${id}/clone`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async copyTournament(id: number, params: CloneTournamentParams = {}): Promise<Tournament> {
    const response = await this.cloneTournament(id, params);
    return response.tournament;
  }

  async openTournament(id: number): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}/open`, {
      method: 'POST',
    });
  }

  async closeTournament(id: number): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}/close`, {
      method: 'POST',
    });
  }

  async completeTournament(id: number): Promise<Tournament> {
    return this.request(`/api/v1/tournaments/${id}/complete`, {
      method: 'POST',
    });
  }

  // Organization endpoints
  async getOrganization(slug: string): Promise<Organization> {
    return this.request(`/api/v1/organizations/${slug}`, {}, false);
  }

  async getOrganizationTournaments(orgSlug: string): Promise<Tournament[]> {
    return this.request(`/api/v1/organizations/${orgSlug}/tournaments`, {}, false);
  }

  async getAdminOrganizationTournaments(orgSlug: string): Promise<Tournament[]> {
    type AdminTournamentSummary = Tournament & {
      date?: string | null;
      capacity?: number | null;
      pending_count?: number;
      registration_count?: number;
      revenue?: number;
    };

    const response = await this.request<{ tournaments: AdminTournamentSummary[] }>(
      `/api/v1/admin/organizations/${orgSlug}/tournaments`
    );
    const tournaments = Array.isArray(response.tournaments) ? response.tournaments : [];

    return tournaments.map((tournament) => ({
      ...tournament,
      year: tournament.year ?? (tournament.date ? new Date(tournament.date).getFullYear() : new Date().getFullYear()),
      event_date: tournament.event_date ?? tournament.date ?? null,
      max_capacity: tournament.max_capacity ?? tournament.capacity ?? 0,
      confirmed_count: tournament.confirmed_count ?? tournament.registration_count ?? 0,
      public_confirmed_count: tournament.public_confirmed_count ?? tournament.registration_count ?? 0,
      sponsor_confirmed_count: tournament.sponsor_confirmed_count ?? 0,
      pending_payment_count: tournament.pending_payment_count ?? tournament.pending_count ?? 0,
      paid_count: tournament.paid_count ?? 0,
      revenue: tournament.revenue ?? 0,
      event_type: tournament.event_type ?? 'golf_tournament',
      short_name: tournament.short_name ?? tournament.name,
      display_name: tournament.display_name ?? tournament.name,
    }));
  }

  /** `fresh` asks for an address no cache has seen, so the service worker can't answer a failed read with a saved copy. */
  async getOrganizationTournament(orgSlug: string, tournamentSlug: string, { fresh = false } = {}): Promise<Tournament> {
    const path = `/api/v1/organizations/${orgSlug}/tournaments/${tournamentSlug}`;
    return fresh ? this.request(`${path}?fresh=${Date.now()}`, { cache: 'no-store' }, false) : this.request(path, {}, false);
  }

  async getMyOrganizations(): Promise<Organization[]> {
    return this.request('/api/v1/admin/organizations');
  }

  async getMyOrganizationsWithToken(token: string): Promise<Organization[]> {
    return this.requestWithToken('/api/v1/admin/organizations', token);
  }

  async createOrganization(
    data: Partial<Organization> & { primary_domain?: string; admin_email?: string }
  ): Promise<Organization> {
    const { primary_domain, admin_email, ...orgFields } = data;
    return this.request('/api/v1/admin/organizations', {
      method: 'POST',
      body: JSON.stringify({
        organization: orgFields,
        primary_domain,
        admin_email,
      }),
    });
  }

  async updateOrganization(id: string, data: Partial<Organization>): Promise<Organization> {
    return this.request(`/api/v1/admin/organizations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ organization: data }),
    });
  }

  // Simple axios-like interface for OrganizationProvider
  async get<T = unknown>(url: string): Promise<{ data: T }> {
    const data = await this.request<T>(url.startsWith('/api') ? url : `/api/v1${url}`, {}, false);
    return { data };
  }

  // Public endpoints (no auth required)
  async getRegistrationStatus(): Promise<RegistrationStatus> {
    return this.request('/api/v1/golfers/registration_status', {}, false);
  }

  async registerGolfer(data: {
    golfer: {
      name: string;
      company?: string;
      address?: string;
      phone: string;
      mobile?: string;
      email: string;
      payment_type: 'stripe' | 'pay_on_day' | 'swipe_simple';
      payment_status?: 'paid' | 'unpaid';
      notes?: string;
      partner_name?: string;
      partner_email?: string;
      partner_phone?: string;
      partner_waiver_accepted_at?: string;
      team_name?: string;
      team_category?: string;
      tshirt_size?: string;
      partner_tshirt_size?: string;
      raffle_tickets_requested?: number;
      raffle_bundle_label?: string;
      is_employee?: boolean;
      employee_number?: string;
    };
    waiver_accepted: boolean;
    tournament_id?: string | number;
    is_employee?: boolean;
    employee_number?: string;
  }): Promise<{ golfer: Golfer; message: string }> {
    return this.request('/api/v1/golfers', {
      method: 'POST',
      body: JSON.stringify(data),
    }, false);
  }

  // Protected endpoints (auth required)
  async getGolfers(params?: {
    tournament_id?: number;
    payment_status?: string;
    payment_type?: string;
    registration_status?: string;
    checked_in?: string;
    assigned?: string;
    search?: string;
    sort_by?: string;
    sort_order?: string;
    page?: number;
    per_page?: number;
  }): Promise<{ golfers: Golfer[]; meta: PaginationMeta }> {
    const searchParams = new URLSearchParams();
    // Add tournament_id if set
    const tournamentId = params?.tournament_id || this.currentTournamentId;
    if (tournamentId) {
      searchParams.append('tournament_id', String(tournamentId));
    }
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (key !== 'tournament_id' && value !== undefined && value !== null && value !== '') {
          searchParams.append(key, String(value));
        }
      });
    }
    const query = searchParams.toString();
    return this.request(`/api/v1/golfers${query ? `?${query}` : ''}`);
  }

  async getPaymentReport(tournamentId?: number): Promise<PaymentReport | null> {
    const id = tournamentId || this.currentTournamentId;
    if (!id) {
      return null;
    }
    return this.request(`/api/v1/tournaments/${id}/payment_report?fresh=${Date.now()}`, { cache: 'no-store' });
  }

  async getGolfer(id: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}`);
  }

  async updateGolfer(id: number, data: Partial<Golfer>): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ golfer: data }),
    });
  }

  async deleteGolfer(id: number): Promise<void> {
    return this.request(`/api/v1/golfers/${id}`, {
      method: 'DELETE',
    });
  }

  async markGolferWaiverSigned(id: number, partner = false): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/mark_waiver_signed`, {
      method: 'POST',
      body: JSON.stringify({ partner }),
    });
  }

  async checkInGolfer(id: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/check_in`, {
      method: 'POST',
    });
  }

  async addPaymentDetails(id: number, data: {
    payment_method: string;
    receipt_number?: string;
    payment_notes?: string;
  }): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/payment_details`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async promoteGolfer(id: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/promote`, {
      method: 'POST',
    });
  }

  async promoteAndCheckInGolfer(
    id: number,
    data?: {
      mark_paid?: boolean;
      payment_method?: string;
      receipt_number?: string;
      payment_amount_cents?: number;
      payment_notes?: string;
    }
  ): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/promote_and_checkin`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async demoteGolfer(id: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/demote`, {
      method: 'POST',
    });
  }

  async cancelGolfer(id: number, reason?: string): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async refundGolfer(id: number, reason?: string): Promise<{ success: boolean; golfer: Golfer; refund: { id: string; amount: number; status: string }; message: string }> {
    return this.request(`/api/v1/golfers/${id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async markGolferRefunded(id: number, reason?: string, refundAmountCents?: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${id}/mark_refunded`, {
      method: 'POST',
      body: JSON.stringify({ reason, refund_amount_cents: refundAmountCents }),
    });
  }

  // Payment Links
  async sendPaymentLink(golferId: number): Promise<{ success: boolean; message: string; payment_link: string }> {
    return this.request(`/api/v1/golfers/${golferId}/send_payment_link`, {
      method: 'POST',
    });
  }

  async toggleEmployee(golferId: number): Promise<Golfer> {
    return this.request(`/api/v1/golfers/${golferId}/toggle_employee`, {
      method: 'POST',
    });
  }

  // Bulk actions
  async bulkSetEmployee(golferIds: number[], isEmployee: boolean): Promise<{
    success: boolean;
    message: string;
    updated_count: number;
    skipped_count: number;
    skipped_reasons?: Array<{ name: string; reason: string }>;
    golfers: Golfer[];
  }> {
    const tournamentId = this.currentTournamentId;
    return this.request('/api/v1/golfers/bulk_set_employee', {
      method: 'POST',
      body: JSON.stringify({ 
        golfer_ids: golferIds, 
        is_employee: isEmployee,
        tournament_id: tournamentId
      }),
    });
  }

  async bulkSendPaymentLinks(golferIds: number[]): Promise<{
    success: boolean;
    message: string;
    sent_count: number;
    skipped_count: number;
    skipped_reasons: Array<{ name: string; reason: string }>;
  }> {
    const tournamentId = this.currentTournamentId;
    return this.request('/api/v1/golfers/bulk_send_payment_links', {
      method: 'POST',
      body: JSON.stringify({ 
        golfer_ids: golferIds,
        tournament_id: tournamentId
      }),
    });
  }

  // A saved copy could offer to pay again after the payment went in, so both reads only take the server's own answer.
  async getPaymentLink(token: string): Promise<PaymentLink> {
    return this.request(`/api/v1/payment_links/${encodeURIComponent(token)}?fresh=${Date.now()}`, { cache: 'no-store' }, false);
  }

  // `expectedAmountCents` is the amount on the Pay button. The API answers 409 if it is not the amount due.
  async openPaymentLink(token: string, expectedAmountCents: number): Promise<CheckoutSession & { redirect_url?: string }> {
    return this.request(`/api/v1/payment_links/${encodeURIComponent(token)}/checkout`, {
      method: 'POST',
      body: JSON.stringify({ expected_amount_cents: expectedAmountCents }),
    }, false);
  }

  // Payments the organizer has to look at
  async getPaymentsToCheck(tournamentId: number): Promise<{ payments: PaymentToCheck[] }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/payment_attempts?fresh=${Date.now()}`, { cache: 'no-store' });
  }

  async askStripeAboutPayment(tournamentId: number, row: PaymentToCheck): Promise<PaymentCheckResult> {
    return this.request(`/api/v1/tournaments/${tournamentId}/payment_attempts/check`, {
      method: 'POST',
      body: JSON.stringify({ golfer_id: row.golfer_id, registration_id: row.registration_id }),
    });
  }

  /** "Not paid. Let them pay again". Only after the organizer has looked in the payment account, and only for the attempt they saw. */
  async letThemPayAgain(tournamentId: number, row: PaymentToCheck): Promise<PaymentCheckResult> {
    return this.request(`/api/v1/tournaments/${tournamentId}/payment_attempts/release`, {
      method: 'POST',
      body: JSON.stringify({ golfer_id: row.golfer_id, registration_id: row.registration_id, attempt_id: row.id, account_checked: true }),
    });
  }

  async markPaymentReviewed(tournamentId: number, attemptId: number): Promise<{ payments: PaymentToCheck[] }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/payment_attempts/${attemptId}/reviewed`, { method: 'POST' });
  }

  async getGolferStats(tournamentId?: number): Promise<GolferStats> {
    const id = tournamentId || this.currentTournamentId;
    const query = id ? `?tournament_id=${id}` : '';
    return this.request(`/api/v1/golfers/stats${query}`);
  }

  // Groups
  async getGroups(tournamentId?: number): Promise<Group[]> {
    const id = tournamentId || this.currentTournamentId;
    const query = id ? `?tournament_id=${id}` : '';
    return this.request(`/api/v1/groups${query}`);
  }

  async getGroup(id: number): Promise<Group> {
    return this.request(`/api/v1/groups/${id}`);
  }

  async createGroup(
    options?: { startingCourseKey?: string | null; holeNumber?: number | null },
    tournamentId?: number
  ): Promise<Group> {
    const id = tournamentId || this.currentTournamentId;
    return this.request('/api/v1/groups', {
      method: 'POST',
      body: JSON.stringify({ 
        starting_course_key: options?.startingCourseKey,
        hole_number: options?.holeNumber,
        tournament_id: id
      }),
    });
  }

  async updateGroup(id: number, data: Partial<Group>): Promise<Group> {
    return this.request(`/api/v1/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ group: data }),
    });
  }

  async deleteGroup(id: number): Promise<void> {
    return this.request(`/api/v1/groups/${id}`, {
      method: 'DELETE',
    });
  }

  async setGroupHole(id: number, startingCourseKey: string | null, holeNumber: number | null): Promise<Group> {
    return this.request(`/api/v1/groups/${id}/set_hole`, {
      method: 'POST',
      body: JSON.stringify({ starting_course_key: startingCourseKey, hole_number: holeNumber }),
    });
  }

  async addGolferToGroup(groupId: number, golferId: number): Promise<Group> {
    return this.request(`/api/v1/groups/${groupId}/add_golfer`, {
      method: 'POST',
      body: JSON.stringify({ golfer_id: golferId }),
    });
  }

  async removeGolferFromGroup(groupId: number, golferId: number): Promise<Group> {
    return this.request(`/api/v1/groups/${groupId}/remove_golfer`, {
      method: 'POST',
      body: JSON.stringify({ golfer_id: golferId }),
    });
  }

  async updateGroupPositions(updates: Array<{
    golfer_id: number;
    group_id: number | null;
    position: number | null;
  }>): Promise<{ message: string }> {
    return this.request('/api/v1/groups/update_positions', {
      method: 'POST',
      body: JSON.stringify({ updates }),
    });
  }

  async batchCreateGroups(count: number, tournamentId?: number): Promise<Group[]> {
    const id = tournamentId || this.currentTournamentId;
    return this.request('/api/v1/groups/batch_create', {
      method: 'POST',
      body: JSON.stringify({ count, tournament_id: id }),
    });
  }

  async autoAssignGolfers(tournamentId?: number): Promise<AutoAssignResult> {
    const id = tournamentId || this.currentTournamentId;
    return this.request('/api/v1/groups/auto_assign', {
      method: 'POST',
      body: JSON.stringify({ tournament_id: id }),
    });
  }

  // Admins
  async getCurrentAdmin(orgSlug?: string): Promise<Admin> {
    const query = orgSlug ? `?org=${encodeURIComponent(orgSlug)}` : '';
    return this.request(`/api/v1/admins/me${query}`);
  }

  async getAdmins(): Promise<Admin[]> {
    return this.request('/api/v1/admins');
  }

  async createAdmin(data: { email: string; name?: string }): Promise<Admin> {
    return this.request('/api/v1/admins', {
      method: 'POST',
      body: JSON.stringify({ admin: data }),
    });
  }

  async updateAdmin(id: number, data: Partial<Admin>): Promise<Admin> {
    return this.request(`/api/v1/admins/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ admin: data }),
    });
  }

  async deleteAdmin(id: number): Promise<void> {
    return this.request(`/api/v1/admins/${id}`, {
      method: 'DELETE',
    });
  }

  // Per-organization payment configuration (replaces legacy global /settings)
  async getOrganizationPaymentConfig(orgSlug: string): Promise<OrganizationPaymentConfigResponse> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(orgSlug)}/payment_config`);
  }

  async updateOrganizationPaymentConfig(
    orgSlug: string,
    data: UpdateOrganizationPaymentConfigInput
  ): Promise<OrganizationPaymentConfigResponse> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(orgSlug)}/payment_config`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_config: data }),
    });
  }

  async rotateOrganizationWebhookToken(orgSlug: string): Promise<OrganizationPaymentConfigResponse> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(orgSlug)}/payment_config/rotate_webhook_token`, {
      method: 'POST',
    });
  }

  // Checkout / Stripe (keyed on golfer-bound cryptographic payment_token)
  // `expectedAmountCents` is the amount on the Pay button. The API answers 409 if it is not the amount due.
  async createCheckoutSession(paymentToken: string, expectedAmountCents?: number): Promise<CheckoutSession> {
    return this.request('/api/v1/checkout', {
      method: 'POST',
      body: JSON.stringify({ payment_token: paymentToken, expected_amount_cents: expectedAmountCents }),
    }, false);
  }

  async createSwipeSimpleCheckout(paymentToken: string, expectedAmountCents?: number): Promise<{ redirect_url?: string; settled?: boolean }> {
    return this.request('/api/v1/checkout/swipe_simple', {
      method: 'POST',
      body: JSON.stringify({ payment_token: paymentToken, expected_amount_cents: expectedAmountCents }),
    }, false);
  }

  async confirmPayment(sessionId: string): Promise<PaymentConfirmation> {
    return this.request('/api/v1/checkout/confirm', {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionId }),
    }, false);
  }

  async getCheckoutSessionStatus(sessionId: string): Promise<{
    session_id: string;
    payment_status: string;
    status: string;
    golfer_id: number | null;
    golfer_name: string | null;
    amount_total: number | null;
  }> {
    return this.request(`/api/v1/checkout/session/${sessionId}`, {}, false);
  }

  // Activity Logs
  async getActivityLogs(params?: {
    tournament_id?: number;
    all_tournaments?: boolean;
    page?: number;
    per_page?: number;
    admin_id?: number;
    action_type?: string;
    target_type?: string;
    target_id?: number;
    start_date?: string;
    end_date?: string;
  }): Promise<{ activity_logs: ActivityLog[]; meta: { current_page: number; per_page: number; total_count: number; total_pages: number } }> {
    const searchParams = new URLSearchParams();
    const tournamentId = params?.tournament_id || this.currentTournamentId;
    if (tournamentId && !params?.all_tournaments) {
      searchParams.set('tournament_id', tournamentId.toString());
    }
    if (params?.all_tournaments) searchParams.set('all_tournaments', 'true');
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.per_page) searchParams.set('per_page', params.per_page.toString());
    if (params?.admin_id) searchParams.set('admin_id', params.admin_id.toString());
    if (params?.action_type) searchParams.set('action_type', params.action_type);
    if (params?.target_type) searchParams.set('target_type', params.target_type);
    if (params?.target_id) searchParams.set('target_id', params.target_id.toString());
    if (params?.start_date) searchParams.set('start_date', params.start_date);
    if (params?.end_date) searchParams.set('end_date', params.end_date);
    
    const query = searchParams.toString();
    return this.request(`/api/v1/activity_logs${query ? `?${query}` : ''}`);
  }

  async getActivityLogSummary(tournamentId?: number): Promise<ActivityLogSummary> {
    const id = tournamentId || this.currentTournamentId;
    const query = id ? `?tournament_id=${id}` : '';
    return this.request(`/api/v1/activity_logs/summary${query}`);
  }

  async getGolferActivityHistory(golferId: number): Promise<{ activity_logs: ActivityLog[]; golfer_id: number; golfer_name: string }> {
    return this.request(`/api/v1/activity_logs/golfer/${golferId}`);
  }

  // Tenant resolution & Super Admin Organization / Domain CRUD
  async resolveTenant(slug?: string): Promise<ResolvedTenant> {
    const query = slug ? `?slug=${encodeURIComponent(slug)}` : '';
    return this.request(`/api/v1/tenant${query}`, {}, false);
  }

  async getAdminOrganizations(): Promise<Organization[]> {
    return this.request('/api/v1/admin/organizations');
  }

  async deleteOrganization(slug: string): Promise<void> {
    await this.request(`/api/v1/admin/organizations/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
  }

  async getOrganizationDomains(slug: string): Promise<{ domains: OrganizationDomain[] }> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(slug)}/domains`);
  }

  async createOrganizationDomain(
    slug: string,
    data: { hostname: string; is_primary?: boolean }
  ): Promise<{ domain: OrganizationDomain }> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(slug)}/domains`, {
      method: 'POST',
      body: JSON.stringify({ domain: data }),
    });
  }

  async updateOrganizationDomain(
    slug: string,
    domainId: string,
    data: { hostname?: string; is_primary?: boolean; verified_at?: string | null }
  ): Promise<{ domain: OrganizationDomain }> {
    return this.request(
      `/api/v1/admin/organizations/${encodeURIComponent(slug)}/domains/${encodeURIComponent(domainId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ domain: data }),
      }
    );
  }

  async deleteOrganizationDomain(slug: string, domainId: string): Promise<void> {
    await this.request(
      `/api/v1/admin/organizations/${encodeURIComponent(slug)}/domains/${encodeURIComponent(domainId)}`,
      { method: 'DELETE' }
    );
  }

  // Organization & Tournament Features Catalog / Flags
  async getOrganizationFeatures(slug: string): Promise<OrganizationFeaturesResponse> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(slug)}/features`);
  }

  async updateOrganizationFeatures(
    slug: string,
    payload: {
      organization_features?: Partial<Record<FeatureKey, boolean | null>>;
      tournament_id?: number;
      tournament_features?: Partial<Record<FeatureKey, boolean | null>>;
      features?: Partial<Record<FeatureKey, boolean | null>>;
    }
  ): Promise<OrganizationFeaturesResponse> {
    return this.request(`/api/v1/admin/organizations/${encodeURIComponent(slug)}/features`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  // Employee Numbers (public validation + admin CRUD, feature-gated by :employee_pricing)
  async validateEmployeeNumber(
    employeeNumber: string,
    tournamentId?: number,
    organizationSlug?: string
  ): Promise<EmployeeNumberValidationResponse> {
    return this.request(
      '/api/v1/employee_numbers/validate',
      {
        method: 'POST',
        body: JSON.stringify({
          employee_number: employeeNumber,
          tournament_id: tournamentId,
          organization_slug: organizationSlug,
        }),
      },
      false
    );
  }

  async getEmployeeNumbers(params?: {
    tournament_id?: number;
    search?: string;
    status?: 'all' | 'available' | 'used';
  }): Promise<EmployeeNumbersListResponse> {
    const searchParams = new URLSearchParams();
    const tournamentId = params?.tournament_id || this.currentTournamentId;
    if (tournamentId) searchParams.set('tournament_id', String(tournamentId));
    if (params?.search) searchParams.set('search', params.search);
    if (params?.status && params.status !== 'all') searchParams.set('status', params.status);
    const query = searchParams.toString();
    return this.request(`/api/v1/employee_numbers${query ? `?${query}` : ''}`);
  }

  async createEmployeeNumber(data: {
    tournament_id: number;
    employee_number: string;
    employee_name?: string;
  }): Promise<{ employee_number: EmployeeNumberRecord; stats: EmployeeNumberStats }> {
    return this.request('/api/v1/employee_numbers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async bulkCreateEmployeeNumbers(data: {
    tournament_id: number;
    employee_numbers?: Array<string | { employee_number: string; employee_name?: string }>;
    raw_text?: string;
  }): Promise<BulkCreateEmployeeNumbersResponse> {
    return this.request('/api/v1/employee_numbers/bulk_create', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateEmployeeNumber(
    id: number,
    data: {
      employee_number?: string;
      employee_name?: string;
      release?: boolean;
      used?: boolean;
    }
  ): Promise<{ employee_number: EmployeeNumberRecord; stats: EmployeeNumberStats }> {
    return this.request(`/api/v1/employee_numbers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteEmployeeNumber(id: number, options?: { release?: boolean }): Promise<void> {
    const query = options?.release ? '?release=true' : '';
    return this.request(`/api/v1/employee_numbers/${id}${query}`, {
      method: 'DELETE',
    });
  }

  // Real Teams: Registrations & Team Members (1/2/4 players + partial teams)
  async getTournamentRegistrations(
    tournamentId: number,
    params?: {
      registration_status?: string;
      payment_status?: string;
      search?: string;
      page?: number;
      per_page?: number;
    }
  ): Promise<{
    registrations: Registration[];
    capacity_summary: CapacitySummary;
    meta: { current_page: number; per_page: number; total_count: number; total_pages: number };
  }> {
    const searchParams = new URLSearchParams();
    if (params?.registration_status) searchParams.set('registration_status', params.registration_status);
    if (params?.payment_status) searchParams.set('payment_status', params.payment_status);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.per_page) searchParams.set('per_page', params.per_page.toString());

    const query = searchParams.toString();
    return this.request(`/api/v1/tournaments/${tournamentId}/registrations${query ? `?${query}` : ''}`);
  }

  async createRegistration(
    tournamentId: number,
    payload: CreateRegistrationPayload
  ): Promise<CreateRegistrationResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/registrations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, false);
  }

  /** Finds a saved entry again by its own token, within its event only. */
  async resumeRegistration(tournamentId: number, paymentToken: string, organizationSlug: string): Promise<{ state: SavedEntryState; registration: SavedEntry }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/registrations/resume`, {
      method: 'POST',
      body: JSON.stringify({ payment_token: paymentToken, organization_slug: organizationSlug }),
    }, false);
  }

  async getRegistration(id: number): Promise<{ registration: Registration }> {
    return this.request(`/api/v1/registrations/${id}`);
  }

  async updateRegistration(
    id: number,
    data: Partial<Registration> & { team_members_attributes?: Record<string, unknown>[] }
  ): Promise<{ registration: Registration }> {
    return this.request(`/api/v1/registrations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ registration: data }),
    });
  }

  async assignRegistrationGroup(
    id: number,
    groupId: number | null
  ): Promise<{ registration: Registration; group?: { id: number; group_number: number; player_count: number; max_golfers: number; starting_position_label: string } }> {
    return this.request(`/api/v1/registrations/${id}/assign_group`, {
      method: 'POST',
      body: JSON.stringify({ group_id: groupId }),
    });
  }

  async syncRegistrationRaffleTickets(id: number): Promise<{ registration: Registration; raffle_tickets: unknown[] }> {
    return this.request(`/api/v1/registrations/${id}/sync_raffle_tickets`, {
      method: 'POST',
    });
  }

  async markTeamMemberWaiverSigned(id: number): Promise<{ team_member: TeamMember }> {
    return this.request(`/api/v1/team_members/${id}/mark_waiver_signed`, {
      method: 'POST',
    });
  }

  async checkInTeamMember(id: number): Promise<{ team_member: TeamMember; registration: Registration }> {
    return this.request(`/api/v1/team_members/${id}/check_in`, {
      method: 'POST',
    });
  }

  async undoCheckInTeamMember(id: number): Promise<{ team_member: TeamMember; registration: Registration }> {
    return this.request(`/api/v1/team_members/${id}/undo_check_in`, {
      method: 'POST',
    });
  }

  // Payout Settlements & Disbursements
  async getTournamentSettlement(tournamentId?: number): Promise<TournamentSettlementResponse> {
    const id = tournamentId || this.currentTournamentId;
    if (!id) throw new Error('Tournament ID is required');
    return this.request(`/api/v1/tournaments/${id}/settlement`);
  }

  async calculateTournamentSettlement(
    tournamentId: number,
    payload?: { adjustment_cents?: number; adjustment_notes?: string }
  ): Promise<TournamentSettlementResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/settlement/calculate`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  }

  async finalizeTournamentSettlement(tournamentId: number): Promise<TournamentSettlementResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/settlement/finalize`, {
      method: 'POST',
    });
  }

  async createTournamentPayout(
    tournamentId: number,
    payload: {
      amount_cents: number;
      provider: 'check' | 'manual' | 'ach';
      provider_payout_id?: string;
      payee_name?: string;
      bank_name?: string;
      notes?: string;
      mark_paid?: boolean;
      paid_at?: string;
      idempotency_key?: string;
    }
  ): Promise<TournamentSettlementResponse & { payout: TournamentPayoutRecord; idempotent_replay?: boolean }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/settlement/payouts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async markTournamentPayoutPaid(
    tournamentId: number,
    payoutId: string,
    payload?: { provider_payout_id?: string; notes?: string; paid_at?: string }
  ): Promise<TournamentSettlementResponse & { payout: TournamentPayoutRecord }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/settlement/payouts/${encodeURIComponent(payoutId)}/mark_paid`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  }

  async voidTournamentPayout(
    tournamentId: number,
    payoutId: string,
    voidReason: string
  ): Promise<TournamentSettlementResponse & { payout: TournamentPayoutRecord }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/settlement/payouts/${encodeURIComponent(payoutId)}/void`, {
      method: 'POST',
      body: JSON.stringify({ void_reason: voidReason }),
    });
  }

  async downloadTournamentSettlementCsv(tournamentId: number): Promise<Blob> {
    const token = this.getAuthToken ? await this.getAuthToken() : null;
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE_URL}/api/v1/tournaments/${tournamentId}/settlement/export`, {
      headers,
    });
    if (!res.ok) {
      throw new Error(`Failed to export statement CSV (${res.status})`);
    }
    return res.blob();
  }

  // Priced Sponsor Tiers & Online Sponsor Checkout
  async getSponsorTiers(tournamentId: number): Promise<SponsorTiersListResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsor_tiers`);
  }

  async createSponsorTier(
    tournamentId: number,
    payload: SponsorTierInput
  ): Promise<{ sponsor_tier: PricedSponsorTier; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsor_tiers`, {
      method: 'POST',
      body: JSON.stringify({ sponsor_tier: payload }),
    });
  }

  async updateSponsorTier(
    tournamentId: number,
    tierId: number,
    payload: Partial<SponsorTierInput>
  ): Promise<{ sponsor_tier: PricedSponsorTier; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsor_tiers/${tierId}`, {
      method: 'PATCH',
      body: JSON.stringify({ sponsor_tier: payload }),
    });
  }

  async deleteSponsorTier(tournamentId: number, tierId: number): Promise<{ message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsor_tiers/${tierId}`, {
      method: 'DELETE',
    });
  }

  async checkoutSponsorTier(
    tournamentId: number,
    tierId: number,
    payload: {
      name: string;
      email: string;
      website_url?: string;
      description?: string;
    }
  ): Promise<SponsorTierCheckoutResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsor_tiers/${tierId}/checkout`, {
      method: 'POST',
      body: JSON.stringify({ sponsor: payload }),
    });
  }

  async reserveSponsorTierByCheck(
    tournamentId: number,
    tierId: number,
    payload: {
      name: string;
      email: string;
      website_url?: string;
      description?: string;
      logoFile?: File | null;
    }
  ): Promise<SponsorCheckReservationResponse> {
    if (payload.logoFile) {
      const formData = new FormData();
      formData.append('name', payload.name);
      formData.append('email', payload.email);
      if (payload.website_url) formData.append('website_url', payload.website_url);
      if (payload.description) formData.append('description', payload.description);
      formData.append('logo', payload.logoFile);

      const response = await fetch(
        `${API_BASE_URL}/api/v1/tournaments/${tournamentId}/sponsor_tiers/${tierId}/reserve_check`,
        {
          method: 'POST',
          body: formData,
        }
      );
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(error.errors?.[0] || error.error || error.message || 'Request failed');
      }
      return response.json();
    }

    return this.request(
      `/api/v1/tournaments/${tournamentId}/sponsor_tiers/${tierId}/reserve_check`,
      {
        method: 'POST',
        body: JSON.stringify({
          sponsor: {
            name: payload.name,
            email: payload.email,
            website_url: payload.website_url,
            description: payload.description,
          },
        }),
      },
      false
    );
  }

  async markSponsorCheckPaid(
    tournamentId: number,
    sponsorId: number,
    payload?: { check_number?: string; check_notes?: string }
  ): Promise<{ sponsor: Record<string, unknown>; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/sponsors/${sponsorId}/mark_check_paid`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  }

  // Registration Add-Ons (Super Tickets, Mulligans, Contests)
  async getTournamentAddOns(tournamentId: number, authenticated = false): Promise<{ add_ons: TournamentAddOn[] }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/add_ons`, {}, authenticated);
  }

  async createTournamentAddOn(
    tournamentId: number,
    payload: TournamentAddOnInput
  ): Promise<{ add_on: TournamentAddOn; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/add_ons`, {
      method: 'POST',
      body: JSON.stringify({ add_on: payload }),
    });
  }

  async updateTournamentAddOn(
    tournamentId: number,
    addOnId: number,
    payload: Partial<TournamentAddOnInput>
  ): Promise<{ add_on: TournamentAddOn; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/add_ons/${addOnId}`, {
      method: 'PATCH',
      body: JSON.stringify({ add_on: payload }),
    });
  }

  async deleteTournamentAddOn(
    tournamentId: number,
    addOnId: number
  ): Promise<{ deleted?: boolean; deactivated?: boolean; add_on?: TournamentAddOn; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/add_ons/${addOnId}`, {
      method: 'DELETE',
    });
  }

  // Standalone Donations
  async getDonationsSummary(tournamentId: number): Promise<DonationSummaryResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/donations/summary`);
  }

  async checkoutDonation(
    tournamentId: number,
    payload: {
      donor_name: string;
      donor_email?: string;
      donor_phone?: string;
      amount_cents: number;
      anonymous?: boolean;
      message?: string;
    }
  ): Promise<DonationCheckoutResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/donations/checkout`, {
      method: 'POST',
      body: JSON.stringify({ donation: payload }),
    });
  }

  async getAdminDonations(tournamentId: number): Promise<AdminDonationsResponse> {
    return this.request(`/api/v1/tournaments/${tournamentId}/donations`);
  }

  async createOfflineDonation(
    tournamentId: number,
    payload: {
      donor_name: string;
      donor_email?: string;
      donor_phone?: string;
      amount_cents: number;
      payment_type?: 'cash' | 'check' | 'offline';
      payment_method?: string;
      anonymous?: boolean;
      message?: string;
    }
  ): Promise<{ donation: AdminDonationRecord; tax_receipt: TaxReceiptPayload | null; message: string }> {
    return this.request(`/api/v1/tournaments/${tournamentId}/donations`, {
      method: 'POST',
      body: JSON.stringify({ donation: payload }),
    });
  }

  async refundDonation(
    tournamentId: number,
    donationId: number,
    payload?: {
      amount_cents?: number;
      reason?: string;
      idempotency_key?: string;
    }
  ): Promise<{
    donation: AdminDonationRecord;
    refund: { id: string | null; amount_cents: number; status: string; full_refund: boolean };
    message: string;
  }> {
    const headers: Record<string, string> = {};
    if (payload?.idempotency_key) {
      headers['Idempotency-Key'] = payload.idempotency_key;
    }
    return this.request(`/api/v1/tournaments/${tournamentId}/donations/${donationId}/refund`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {}),
    });
  }
}

export interface TaxReceiptPayload {
  enabled: boolean;
  applicable: boolean;
  item_type: 'registration' | 'sponsorship' | 'donation';
  amount_cents: number;
  player_count: number;
  fmv_per_player_cents: number;
  fmv_cents: number;
  deductible_cents: number;
  tax_org_name: string | null;
  tax_org_ein: string | null;
  disclaimer: string | null;
  receipt_copy: string | null;
}

export interface PricedSponsorTier {
  id: number;
  organization_id: string;
  tournament_id: number;
  key: string;
  label: string;
  description: string | null;
  price_cents: number;
  included_player_slots: number;
  max_quantity: number | null;
  claimed_count: number;
  sold_count: number;
  remaining_quantity: number | null;
  sold_out: boolean;
  benefits: string[];
  online_checkout_enabled: boolean;
  sort_order: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface SponsorTierInput {
  key: string;
  label: string;
  description?: string | null;
  price_cents: number;
  included_player_slots: number;
  max_quantity?: number | null;
  benefits?: string[];
  online_checkout_enabled?: boolean;
  sort_order?: number;
}

export interface SponsorTiersListResponse {
  sponsor_tiers: PricedSponsorTier[];
  payment_mode: string;
  external_checkout_url: string | null;
  allow_sponsor_check_invoice?: boolean;
  checks_payable_to?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  organization_name?: string | null;
  tournament_name?: string | null;
  event_date?: string | null;
  location_name?: string | null;
  tax_receipt_enabled: boolean;
  fmv_per_player_cents: number;
  tax_org_name: string | null;
  tax_org_ein: string | null;
}

export interface SponsorCheckInvoice {
  invoice_number: string;
  invoiced_at: string | null;
  status: string;
  organization_name: string;
  tournament_name: string;
  event_date: string | null;
  location_name: string | null;
  checks_payable_to: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  sponsor_name: string;
  sponsor_email: string;
  sponsor_website_url: string | null;
  sponsor_logo_url: string | null;
  tier_label: string;
  tier_description: string | null;
  included_player_slots: number;
  benefits: string[];
  amount_cents: number;
  tax_receipt: TaxReceiptPayload | null;
}

export interface SponsorCheckReservationResponse {
  sponsor: SponsorTierCheckoutResponse['sponsor'] & {
    invoice_number: string;
    invoiced_at: string | null;
    logo_url: string | null;
  };
  invoice: SponsorCheckInvoice;
  message: string;
}

export type TournamentAddOnCategory = 'mulligans' | 'contest' | 'super_ticket' | 'raffle_bundle' | 'other';

export interface TournamentAddOn {
  id: number;
  organization_id: string;
  tournament_id: number;
  name: string;
  description: string | null;
  price_cents: number;
  max_quantity_per_order: number;
  max_total_quantity: number | null;
  remaining_quantity: number | null;
  sold_out: boolean;
  sold_quantity?: number;
  revenue_cents?: number;
  category: TournamentAddOnCategory;
  active: boolean;
  sort_order: number;
}

export interface TournamentAddOnInput {
  name: string;
  description?: string | null;
  price_cents: number;
  max_quantity_per_order?: number;
  max_total_quantity?: number | null;
  category?: TournamentAddOnCategory;
  active?: boolean;
  sort_order?: number;
}

export interface GolferAddOnItem {
  id: number;
  tournament_add_on_id: number;
  name: string;
  category: TournamentAddOnCategory;
  quantity: number;
  unit_price_cents?: number;
  line_total_cents?: number;
}

export interface SponsorTierCheckoutResponse {
  checkout_url: string;
  session_id?: string;
  payment_mode?: string;
  external_link?: boolean;
  test_mode?: boolean;
  sponsor: {
    id: number;
    name: string;
    tier: string;
    tier_display: string;
    sponsor_tier_id: number | null;
    login_email: string | null;
    slot_count: number;
    payment_type: string | null;
    payment_status: string;
    payment_amount_cents: number | null;
  };
  tax_receipt: TaxReceiptPayload | null;
}

export interface PublicDonationItem {
  id: number;
  display_name: string;
  anonymous: boolean;
  amount_cents: number;
  message: string | null;
  paid_at: string | null;
}

export interface DonationSummaryResponse {
  total_raised_cents: number;
  donor_count: number;
  recent_donations: PublicDonationItem[];
  payment_mode: string;
  external_donation_url: string | null;
  tax_receipt_enabled: boolean;
  tax_org_name: string | null;
  tax_org_ein: string | null;
}

export interface DonationCheckoutResponse {
  checkout_url: string;
  session_id?: string;
  payment_mode?: string;
  external_link?: boolean;
  test_mode?: boolean;
  donation: PublicDonationItem;
  tax_receipt: TaxReceiptPayload | null;
}

export interface AdminDonationRecord {
  id: number;
  organization_id: string;
  tournament_id: number | null;
  donor_name: string;
  donor_email: string | null;
  donor_phone: string | null;
  amount_cents: number;
  tax_deductible_cents: number;
  refundable_cents?: number;
  partially_refunded?: boolean;
  payment_type: string;
  payment_status: string;
  payment_method: string | null;
  stripe_payment_intent_id?: string | null;
  stripe_refund_id?: string | null;
  stripe_account_origin: string | null;
  stripe_fee_cents: number | null;
  refund_amount_cents: number;
  refund_reason?: string | null;
  refunded_at: string | null;
  refunded_by_id?: number | null;
  dispute_id?: string | null;
  dispute_status?: string | null;
  disputed_at?: string | null;
  anonymous: boolean;
  message: string | null;
  paid_at: string | null;
  tax_receipt_sent_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface AdminDonationsResponse {
  donations: AdminDonationRecord[];
  totals: {
    total_raised_cents: number;
    paid_count: number;
    pending_count: number;
    disputed_count?: number;
    refunded_cents: number;
    stripe_cents: number;
    offline_cents: number;
  };
}

export interface SettlementSummaryNumbers {
  gross_cents: number;
  refund_cents: number;
  processing_fee_cents: number;
  platform_fee_cents: number;
  adjustment_cents: number;
  net_cents: number;
  organizer_proceeds_cents: number;
  paid_cents: number;
  pending_payout_cents: number;
  payable_cents: number;
  breakdown: Record<string, unknown>;
  source_digest: string | null;
}

export interface TournamentSettlementRecord extends SettlementSummaryNumbers {
  id: string;
  organization_id: string;
  tournament_id: number;
  version: number;
  status: 'draft' | 'finalized';
  currency: string;
  adjustment_notes: string | null;
  remaining_payout_capacity_cents: number;
  ledger_changed_since_calculation: boolean;
  calculated_at: string | null;
  finalized_at: string | null;
  finalized_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface TournamentPayoutRecord {
  id: string;
  organization_id: string;
  tournament_id: number;
  settlement_id: string;
  amount_cents: number;
  currency: string;
  status: 'pending' | 'paid' | 'voided';
  provider: 'check' | 'manual' | 'ach';
  provider_payout_id: string | null;
  payee_snapshot: {
    payee_name?: string;
    bank_name?: string;
    payout_notes?: string;
  };
  initiated_at: string | null;
  paid_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
  recorded_by_name: string | null;
  notes: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface SettlementLineItem {
  source_type: string;
  source_id: number | string;
  label: string;
  email: string | null;
  payment_status: string;
  payment_method: string | null;
  stripe_account_origin: string | null;
  gross_cents: number;
  refund_cents: number;
  processing_fee_cents: number;
  fee_source: 'actual' | 'estimated';
  paid_at: string | null;
  refunded_at: string | null;
}

export interface TournamentSettlementResponse {
  tournament: {
    id: number;
    name: string;
    slug: string;
    event_date: string | null;
  };
  payment_mode: string;
  payee_defaults: {
    payee_name: string | null;
    bank_name: string | null;
    payout_notes: string | null;
  };
  can_manage_payouts: boolean;
  settlement: TournamentSettlementRecord | null;
  live_preview: SettlementSummaryNumbers;
  line_items: SettlementLineItem[];
  settlements: TournamentSettlementRecord[];
  payouts: TournamentPayoutRecord[];
}

// Export singleton instance
export const api = new ApiClient();
