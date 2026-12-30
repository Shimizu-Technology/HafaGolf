class Golfer < ApplicationRecord
  include PaidAmount
  include PayableEntry

  belongs_to :tournament
  belongs_to :group, optional: true
  belongs_to :sponsor, optional: true
  belongs_to :employee_number_record, class_name: "EmployeeNumber", optional: true
  belongs_to :refunded_by, class_name: "User", optional: true
  belongs_to :payment_verified_by, class_name: "User", foreign_key: :payment_verified_by_id, optional: true
  belongs_to :checked_in_by, class_name: "User", foreign_key: :checked_in_by_id, optional: true
  has_one :registration, dependent: :nullify
  has_many :scores, dependent: :destroy
  has_many :raffle_tickets, dependent: :nullify
  has_many :golfer_add_ons, dependent: :destroy

  before_destroy :release_employee_number!

  # Validations
  validates :name, presence: true
  validates :email, presence: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validate :email_unique_for_active_registration
  validates :phone, presence: true, unless: :sponsored?
  validates :payment_type, presence: true, inclusion: { in: %w[stripe pay_on_day swipe_simple walk_in sponsor] }
  validates :payment_status, inclusion: { in: %w[paid unpaid pending refunded disputed], allow_nil: true }
  validates :registration_status, inclusion: { in: %w[confirmed waitlist cancelled pending], allow_nil: true }
  validates :waiver_accepted_at, presence: true,
            if: -> { !historical_import && !sponsored? && tournament&.waiver_enabled != false && (new_record? || will_save_change_to_waiver_accepted_at?) }
  validates :tournament_id, presence: true
  validates :team_category, inclusion: { in: %w[Male Female Co-Ed] }, allow_blank: true, unless: :sponsored?
  validate :team_category_required_for_unsponsored_registration

  # Scopes - Active golfers (not cancelled)
  scope :active, -> { where.not(registration_status: "cancelled") }
  scope :confirmed, -> { where(registration_status: "confirmed") }
  scope :waitlist, -> { where(registration_status: "waitlist") }
  scope :cancelled, -> { where(registration_status: "cancelled") }
  
  # Payment scopes
  scope :paid, -> { where(payment_status: "paid") }
  scope :unpaid, -> { where(payment_status: "unpaid") }
  scope :refunded, -> { where(payment_status: "refunded") }
  
  # Check-in scopes
  scope :checked_in, -> { where.not(checked_in_at: nil) }
  scope :not_checked_in, -> { where(checked_in_at: nil) }
  
  # Group scopes
  scope :unassigned, -> { where(group_id: nil) }
  scope :assigned, -> { where.not(group_id: nil) }
  
  # Payment type scopes
  scope :pay_now, -> { where(payment_type: "stripe") }
  scope :pay_on_day, -> { where(payment_type: "pay_on_day") }
  
  # Tournament scope
  scope :for_tournament, ->(tournament_id) { where(tournament_id: tournament_id) }

  private

  def email_unique_for_active_registration
    # A cancelled golfer holds no place, so their payment can still be put right after someone else, or they
    # themselves, signed up again with that email. Bringing them back runs the check.
    return if cancelled? || email.blank? || tournament_id.blank?
    return if registration_source == "admin"

    existing = Golfer.where(tournament_id: tournament_id, email: email)
                     .where.not(registration_status: 'cancelled')
    existing = existing.where.not(id: id) if persisted?
    existing = existing.where.not(registration_source: "admin")

    if existing.exists?
      errors.add(:email, 'has already registered for this tournament')
    end
  end

  def team_category_required_for_unsponsored_registration
    return if sponsored?
    return if team_category.present?
    return unless new_record? || will_save_change_to_team_category?

    errors.add(:team_category, "can't be blank")
  end

  public

  # Set registration status based on capacity
  before_validation :set_registration_status, on: :create
  before_validation :set_default_payment_status, on: :create

  # Callbacks - use after_commit to ensure golfer is persisted before jobs run
  # For Stripe payments, emails are sent AFTER payment is confirmed (in CheckoutController#confirm)
  # For pay_on_day, emails are sent immediately on registration
  after_commit :send_confirmation_email, on: :create, if: :should_send_immediate_emails?
  after_commit :send_sms_confirmation, on: :create, if: :should_send_immediate_emails?
  after_commit :notify_admin, on: :create, if: :should_send_immediate_emails?


  # Status check methods
  def checked_in?
    checked_in_at.present?
  end

  def cancelled?
    registration_status == "cancelled"
  end

  def refunded?
    payment_status == "refunded"
  end

  def can_refund?
    payment_status == "paid" && payment_type == "stripe" && stripe_payment_intent_id.present? && !refunded?
  end

  def can_cancel?
    !cancelled?
  end

  def assign_to_group(group:, position:)
    assign_attributes(group: group, position: position)
    save!(validate: false)
    true
  rescue ActiveRecord::ActiveRecordError
    errors.add(:base, "Unable to assign golfer to this starting position")
    false
  end

  def clear_group_assignment
    clear_group_assignment!
    true
  rescue ActiveRecord::ActiveRecordError
    errors.add(:base, "Unable to clear golfer starting position")
    false
  end

  def clear_group_assignment!
    assign_attributes(group: nil, position: nil)
    save!(validate: false)
  end

  # Magic Link methods
  MAGIC_LINK_EXPIRY = 24.hours

  def generate_magic_link!
    token = SecureRandom.urlsafe_base64(32)
    update!(
      magic_link_token: token,
      magic_link_expires_at: Time.current + MAGIC_LINK_EXPIRY
    )
    token
  end

  def magic_link_valid?
    magic_link_token.present? && 
      magic_link_expires_at.present? && 
      magic_link_expires_at > Time.current
  end

  def clear_magic_link!
    update!(magic_link_token: nil, magic_link_expires_at: nil)
  end

  def magic_link_url
    OrgUrlBuilder.golfer_magic_link_url(self)
  end

  # Find golfer by magic link token (class method)
  def self.find_by_magic_link(token)
    return nil if token.blank?
    
    golfer = find_by(magic_link_token: token)
    return nil unless golfer&.magic_link_valid?
    
    golfer
  end

  # Find golfers by email for active tournaments (class method)
  def self.find_for_scoring_access(email, organization: nil)
    return [] if email.blank?

    # Find active tournaments (open, closed, or in_progress)
    active_statuses = %w[open closed in_progress]

    scope = joins(:tournament)
      .where("LOWER(golfers.email) = ?", email.downcase.strip)
      .where(tournaments: { status: active_statuses })
      .where.not(registration_status: "cancelled")
      .includes(:tournament, :group)
      .order("tournaments.event_date DESC")

    scope = scope.where(tournaments: { organization_id: organization.id }) if organization.present?
    scope
  end

  def check_in!(admin: nil)
    return true if checked_in?

    assign_attributes(
      checked_in_at: Time.current,
      checked_in_by_id: admin&.id,
      checked_in_by_name: admin&.name || admin&.email
    )
    save!(validate: false)
  end

  def undo_check_in!
    return true unless checked_in?

    assign_attributes(
      checked_in_at: nil,
      checked_in_by_id: nil,
      checked_in_by_name: nil
    )
    save!(validate: false)
  end

  def verify_payment!(admin:, method: nil, notes: nil, amount_cents: nil, shown_cents: nil, receipt_number: nil)
    accept_payment!(
      typed_cents: amount_cents,
      shown_cents: shown_cents,
      validate: false,
      paid_at: Time.current,
      payment_method: method,
      receipt_number: receipt_number || self.receipt_number,
      payment_notes: notes,
      payment_verified_by_id: admin.id,
      payment_verified_by_name: admin.name || admin.email,
      payment_verified_at: Time.current
    )
  end

  # A refund given by hand. Call it in the lock.
  def check_manual_refund!(seen_updated_at)
    raise PaidAmount::Invalid, "This golfer has already been refunded" if refunded?
    raise PaidAmount::Invalid, "This golfer paid via Stripe. Use the refund action to process through Stripe." if card_charged? && payment_status == "paid"
    raise PaidAmount::Invalid, PaidAmount::COMP_HAS_NO_REFUND if paid_comp?

    check_page!(seen_updated_at)
    raise PaidAmount::Invalid, "This golfer hasn't paid, so there is nothing to refund" unless payment_status == "paid"
  end

  def add_ons_total_cents
    if golfer_add_ons.loaded?
      golfer_add_ons.sum(&:line_total_cents)
    else
      golfer_add_ons.sum("quantity * unit_price_cents").to_i
    end
  end

  def add_ons_summary
    items = golfer_add_ons.loaded? ? golfer_add_ons : golfer_add_ons.includes(:tournament_add_on).to_a
    return nil if items.empty?

    items
      .sort_by { |item| [item.tournament_add_on&.sort_order.to_i, item.id.to_i] }
      .filter_map { |item| item.tournament_add_on&.name.present? ? "#{item.quantity}× #{item.tournament_add_on.name}" : nil }
      .join(" · ")
      .presence
  end

  def add_ons_breakdown(include_prices: true)
    items = golfer_add_ons.loaded? ? golfer_add_ons : golfer_add_ons.includes(:tournament_add_on).to_a
    items
      .sort_by { |item| [item.tournament_add_on&.sort_order.to_i, item.id.to_i] }
      .map { |item| item.as_summary_json(include_prices: include_prices) }
  end

  def employee_number
    employee_number_record&.employee_number
  end

  def last_name
    return nil if name.blank?

    name.split.last
  end

  # An event without a fee is shown as Free, so it costs nothing.
  def expected_entry_fee_cents
    if is_employee? &&
       tournament&.employee_entry_fee.present? &&
       Features.for(tournament.organization, tournament).enabled?(:employee_pricing)
      tournament.employee_entry_fee
    else
      tournament&.entry_fee.to_i
    end
  end

  # What this golfer owes: the price saved with the entry, add-ons included. A saved $0 is $0; older records may have none.
  # An imported entry is also a team registration, and that is the one organizers edit, so it decides.
  # Nil when nothing says what is owed. Then nobody is charged, and staff type the amount.
  def price_owed(saved_cents)
    return if card_charged? && payment_status_in_database.in?(PaidAmount::NOT_PAID)
    return registration.amount_due_cents if registration
    return agreed_amount_cents if owes_agreed_price?

    (saved_cents unless payment_undone?) || full_price_cents
  end

  # What the event charges for this entry today.
  def full_price_cents
    expected_entry_fee_cents + add_ons_total_cents
  end

  OLD_WINDOW_CENTS = 30_000

  # The old payment window filled in $300 by itself, whatever the price was, and hid it unless the method was Check.
  # Its log entry has the method and no amount. That method counts, not today's: an edit can't show what the window hid.
  # Until someone confirms what was paid, this counts like a payment without an amount.
  def filled_in_amount?
    return false unless payment_amount_cents == OLD_WINDOW_CENTS && payment_status.in?(PaidAmount::CHARGED) && !card_charged?
    return false if payment_type == "sponsor" || comp?
    return false if (payment_type == "walk_in" ? tournament&.walk_in_price_cents : full_price_cents) == OLD_WINDOW_CENTS

    latest = payment_log.reverse.find { |action, metadata| action != "payment_updated" || metadata.key?("payment_amount_cents") }
    latest.present? && latest.first == "payment_marked" && !latest.last.key?("payment_amount_cents") && latest.last["payment_method"] != "check"
  end

  # Reads the payment history of many golfers at once, so a list doesn't ask for each one.
  def self.preload_payment_log(golfers)
    logs = payment_logs(golfers.map(&:id))
    golfers.each { |golfer| golfer.payment_log = logs.fetch(golfer.id, []) }
  end

  def self.payment_logs(ids)
    ActivityLog.where(target_type: "Golfer", target_id: ids, action: %w[payment_marked payment_verified golfer_promoted_and_checked_in payment_updated])
               .order(:id).pluck(:target_id, :action, :metadata)
               .group_by(&:first).transform_values { |rows| rows.map { |(_, action, metadata)| [action, metadata || {}] } }
  end

  attr_writer :payment_log

  def reload(...)
    @payment_log = nil
    super
  end

  def payment_log
    @payment_log ||= self.class.payment_logs([id]).fetch(id, [])
  end

  def payment_undone? = set_back? || set_back_in_log?

  # An older version could clear every date when it set a golfer back to unpaid. Its log still says so.
  def set_back_in_log?
    return false if payment_amount_cents.nil? || !persisted? || !payment_status_in_database.in?(PaidAmount::NOT_PAID)

    payment_log.any? { |action, metadata| action == "payment_updated" && metadata.values_at("previous_status", "new_status") == %w[paid unpaid] }
  end

  # The same total as lines to show before paying: the entry, then each extra.
  # An organizer can set a total below the extras. That one is shown and charged as a single line.
  def amount_lines
    return registration.amount_lines if registration

    PriceLines.for(self)
  end

  # A cancelled golfer holds no starting position and no employee number.
  def leave_place!
    clear_group_assignment!
    release_employee_number!
  end

  def release_employee_number!
    record = employee_number_record || EmployeeNumber.find_by(used_by_golfer_id: id)
    if record
      record.release!(clear_golfer: false, expected_golfer_id: id)
    end
    if persisted? && !destroyed? && (employee_number_record_id.present? || is_employee?)
      assign_attributes(employee_number_record_id: nil, is_employee: false)
      save!(validate: false)
    end
  end

  def create_raffle_tickets!
    return unless tournament&.raffle_enabled?
    return unless tournament.raffle_include_with_registration?
    return if cancelled? || registration_status == "waitlist"

    ActiveRecord::Base.transaction do
      tournament.lock!
      existing = tournament.raffle_tickets.where(golfer_id: id, price_cents: [0, nil]).order(:id)
      captain_ticket = existing.first
      partner_ticket = existing.second

      captain_phone = normalized_raffle_phone(phone)
      if captain_ticket
        captain_ticket.update!(purchaser_name: name, purchaser_email: email, purchaser_phone: captain_phone)
      else
        tournament.raffle_tickets.create!(
          golfer_id: id,
          purchaser_name: name,
          purchaser_email: email,
          purchaser_phone: captain_phone,
          price_cents: 0,
          payment_status: 'paid',
          purchased_at: Time.current
        )
      end

      if partner_name.present?
        partner_contact_phone = normalized_raffle_phone(partner_phone.presence || phone)
        if partner_ticket
          partner_ticket.update!(
            purchaser_name: partner_name,
            purchaser_email: partner_email.presence || email,
            purchaser_phone: partner_contact_phone
          )
        elsif existing.count < 2
          tournament.raffle_tickets.create!(
            golfer_id: id,
            purchaser_name: partner_name,
            purchaser_email: partner_email.presence || email,
            purchaser_phone: partner_contact_phone,
            price_cents: 0,
            payment_status: 'paid',
            purchased_at: Time.current
          )
        end
      elsif partner_ticket
        partner_ticket.destroy!
      end
    end
  end

  # The raffle tickets asked for at sign-up. They aren't part of what the entry owes or its receipt says,
  # so they wait as unpaid until someone takes the money for them on the raffle page.
  def create_purchased_raffle_tickets!
    return unless tournament&.raffle_enabled?
    return unless raffle_tickets_requested.to_i > 0
    return if cancelled? || registration_status == "waitlist"

    ActiveRecord::Base.transaction do
      tournament.lock!
      existing_purchased = tournament.raffle_tickets
        .where(golfer_id: id)
        .where('price_cents > 0')
        .count

      return if existing_purchased >= raffle_tickets_requested

      tickets_to_create = raffle_tickets_requested - existing_purchased
      per_ticket_cents = tournament.raffle_ticket_price_cents || 500
      buyer_phone = normalized_raffle_phone(phone)

      tickets_to_create.times do
        tournament.raffle_tickets.create!(
          golfer_id: id,
          purchaser_name: name,
          purchaser_email: email,
          purchaser_phone: buyer_phone,
          price_cents: per_ticket_cents,
          payment_status: 'pending'
        )
      end
    end
  end

  def normalized_raffle_phone(raw)
    return raw if raw.blank?

    RafflePhoneValidator.normalize(raw).presence || raw
  end

  # Cancel a golfer's registration (without refund - for unpaid or non-Stripe payments)
  def cancel!(admin: nil, reason: nil)
    with_entry_lock do
      release_employee_number!
      assign_attributes(
        registration_status: "cancelled",
        refund_reason: reason,
        refunded_at: Time.current,
        refunded_by: admin
      )
      save!(validate: false)
    end
  end

  # Process a refund through Stripe and cancel the registration
  def process_refund!(admin:, reason: nil, clear_group_assignment: false, idempotency_key: nil)
    raise "Cannot refund - not a Stripe payment" unless payment_type == "stripe"
    raise "Cannot refund - no payment intent" unless stripe_payment_intent_id.present?
    raise "Already refunded" if refunded?

    org_id = tournament&.organization_id
    organization = nil
    payment_config = nil
    gross = nil
    if org_id.present?
      TenantContext.with_organization(org_id) do
        organization = tournament.organization
        payment_config = organization&.effective_payment_config
        gross = charged_cents || booked_amount_cents
      end
    else
      organization = tournament&.organization
      payment_config = organization&.effective_payment_config
    end

    adapter = Payments::Resolver.for(organization, config: payment_config)

    unless payment_config&.stripe_mode? && adapter.configured?
      raise "Stripe is not configured for this organization"
    end

    # Historical refund safety: block automated cross-account Stripe refunds when
    # the payment originated from a different/legacy Stripe account.
    if stripe_account_origin.present? && adapter.account_origin.present? &&
       stripe_account_origin != adapter.account_origin
      raise "Cannot process automated refund: payment originated on Stripe account '#{stripe_account_origin}', " \
            "which does not match this organization's active Stripe account ('#{adapter.account_origin}'). " \
            "Refund in the original Stripe dashboard and use Mark Refunded."
    end

    gross ||= booked_amount_cents
    remaining = gross.positive? ? [gross - refund_amount_cents.to_i, 0].max : nil

    # Process the refund through Stripe OUTSIDE any DB transaction using per-request api_key
    refund_opts = {
      payment_intent: stripe_payment_intent_id,
      reason: "requested_by_customer",
      idempotency_key: idempotency_key.presence || "golfer-refund-#{id}-#{SecureRandom.uuid}"
    }
    refund_opts[:amount] = remaining if remaining.present? && remaining.positive? && refund_amount_cents.to_i.positive?

    refund = adapter.create_refund(**refund_opts)

    Payments::StripeReconciler.apply_admin_refund!(
      record: self,
      amount_cents: refund.amount.to_i,
      admin: admin,
      refund_id: refund.id,
      refund_status: refund.respond_to?(:status) ? refund.status : "succeeded",
      reason: reason,
      clear_group_assignment: clear_group_assignment
    )

    # Send refund notification email
    GolferMailer.refund_confirmation_email(self).deliver_later rescue nil

    refund
  end

  def group_position_label
    return nil unless group && position
    letter = ("a".."d").to_a[position.to_i - 1] || "x"
    "#{group.group_number}#{letter.upcase}"
  end

  def starting_position_label
    return nil unless group

    group.starting_position_label
  end

  alias_method :hole_position_label, :starting_position_label

  # Check if this is a Stripe payment that's been confirmed
  def stripe_payment_confirmed?
    payment_type == "stripe" && payment_status == "paid" && stripe_payment_intent_id.present?
  end

  # Generate a unique payment token for payment links
  def generate_payment_token!
    return payment_token if payment_token.present?
    
    loop do
      token = SecureRandom.urlsafe_base64(24)
      unless Golfer.exists?(payment_token: token)
        update!(payment_token: token)
        return token
      end
    end
  end

  # The link opens our own page, also when the organizer takes payment on an outside one. The page shows the
  # amount first, and pressing Pay there is how we know a payment was started.
  def payment_link_url
    payment_token.present? ? OrgUrlBuilder.payment_link_url(self) : tournament&.swipe_simple_url.presence
  end

  # Check if payment link can be sent
  def can_send_payment_link?
    can_owe? && !amount_due_cents.nil?
  end

  def can_owe?
    payment_status != "paid" && payment_status != "refunded" && registration_status != "cancelled"
  end

  # Format payment details for display
  def formatted_payment_details
    return nil unless payment_status == "paid" || payment_status == "refunded"

    details = []
    
    if payment_amount_cents.present?
      details << "Amount: $#{'%.2f' % (payment_amount_cents / 100.0)}"
    end

    if stripe_card_brand.present? && stripe_card_last4.present?
      details << "Card: #{stripe_card_brand.capitalize} •••• #{stripe_card_last4}"
    end

    if stripe_payment_intent_id.present?
      details << "Transaction: #{stripe_payment_intent_id}"
    end

    details.join("\n")
  end

  # Format refund details for display
  def formatted_refund_details
    return nil unless refunded?

    details = []
    
    if refund_amount_cents.present?
      details << "Refunded: $#{'%.2f' % (refund_amount_cents / 100.0)}"
    end

    if stripe_refund_id.present?
      details << "Refund ID: #{stripe_refund_id}"
    end

    if refunded_at.present?
      details << "Date: #{refunded_at.in_time_zone('Pacific/Guam').strftime('%B %d, %Y at %I:%M %p')} (Guam Time)"
    end

    if refund_reason.present?
      details << "Reason: #{refund_reason}"
    end

    if refunded_by.present?
      details << "Processed by: #{refunded_by.name || refunded_by.email}"
    end

    details.join("\n")
  end

  private

  # For Stripe payments, don't send emails until payment is confirmed
  # For pay_on_day, send emails immediately
  def sponsored?
    payment_type == 'sponsor'
  end

  def should_send_immediate_emails?
    !historical_import && %w[pay_on_day swipe_simple walk_in].include?(payment_type)
  end

  def set_registration_status
    return if registration_status.present?
    return unless tournament

    # Use unified capacity_summary (covering both legacy golfers and new registrations/team_members)
    # Admin-added golfers using reserved slots can have status manually set
    incoming_players = partner_name.present? ? 2 : 1
    if tournament.public_capacity_available_for?(player_count: incoming_players)
      self.registration_status = "confirmed"
    else
      self.registration_status = "waitlist"
    end
  end

  def set_default_payment_status
    return if payment_status.present?
    
    # All new registrations start as unpaid
    # Stripe payments will be marked as paid after successful checkout
    # Pay on day payments will be marked as paid at check-in
    self.payment_status = "unpaid"
  end

  def send_confirmation_email
    return if Rails.env.test?
    GolferMailer.confirmation_email(self).deliver_later
    # Also send to partner if they have a different email
    if partner_email.present? && partner_email != email
      GolferMailer.partner_confirmation_email(self).deliver_later rescue nil
    end
  rescue StandardError => e
    Rails.logger.error("Failed to send golfer confirmation email: #{e.message}")
  end

  def send_sms_confirmation
    return if Rails.env.test?
    SmsService.send_registration_confirmation(self)
  rescue StandardError => e
    Rails.logger.error("Failed to send SMS confirmation: #{e.message}")
  end

  def notify_admin
    return if Rails.env.test?
    AdminMailer.notify_new_golfer(self).deliver_later
  rescue StandardError => e
    Rails.logger.error("Failed to send admin notification email: #{e.message}")
  end
end
