# frozen_string_literal: true

# The one rule for the money booked when an organizer marks an entry paid. Golfer and Registration share it.
#
# - The amount is written once, when the entry goes from not paid to paid. Marking a paid entry paid again
#   changes nothing, unless the organizer sends a correction.
# - It is the amount the organizer typed. If they typed none, it is what the entry owes at that moment.
# - A comp is an entry, and no money. It is saved and counted at zero, whatever amount came with it, and every report
#   shows comps on their own line. Its price is kept as `agreed_amount_cents`. To turn a comp into a payment, or a
#   payment into a comp, the entry is set to unpaid first, so money that came in never disappears by an edit.
# - A window that showed what is owed sends that figure along. If the entry owes something else by now,
#   nothing is saved and the organizer is asked again, so no figure is booked that they didn't see.
# - Zero is an amount. Only a missing one falls back.
# - Every report reads `booked_amount_cents`. Old payments saved without an amount count at the event's fee,
#   and nothing fills them in later.
# - Only a refund or a correction changes an amount that was received. Setting an entry back to unpaid leaves it
#   on record, with the day it was recorded. That day tells it apart from a price, so it is never charged.
# - `agreed_amount_cents` is what the entry owed when it was paid. An entry set back to unpaid owes that again.
#   Payments recorded before it was kept have none. Then a golfer owes what the event charges today, extras included.
#   For a team, or for a captured card payment, nothing says what is owed: `amount_due_cents` is nil, nobody can pay
#   online, and staff type the amount.
# - An imported golfer and its team registration are one entry: paid, unpaid, refunded or cancelled on one is the same
#   on both. The team's price is the entry's price.
# - Every change by hand goes through `accept_payment!` or `check_payment_edit!`, in the entry's lock. A payment on
#   record changes only from a page that shows the entry as it is now (`check_page!`). A first payment needs no such
#   version: it is only taken while the entry isn't paid, at the amount the page showed, so a check-in or a waiver
#   saved on another device doesn't stop the desk.
module PaidAmount
  extend ActiveSupport::Concern

  MOST_CENTS = 2_147_483_647 # What the column holds.
  CHARGED = %w[paid refunded].freeze
  NOT_PAID = [nil, "", "unpaid", "pending"].freeze
  # What says how an entry was paid, or left. It is the same on a linked golfer and registration.
  LEAVING_COLUMNS = %w[refund_reason refunded_at refunded_by_id].freeze
  PAYMENT_COLUMNS = %w[payment_status payment_amount_cents agreed_amount_cents payment_method receipt_number payment_notes
                       paid_at payment_verified_at payment_verified_by_id payment_verified_by_name
                       refund_amount_cents].freeze + LEAVING_COLUMNS
  PAYMENT_FACTS = %w[payment_status payment_amount_cents payment_method payment_type receipt_number].freeze

  CHECK_AMOUNT = "Check the amount: an earlier payment was recorded for this entry and then undone, so what it owes isn't known. " \
                 "Type the amount that was paid."
  CONFIRM_FIRST = "The amount on this payment still has to be checked. On the Payments page, say what was paid. Then edit the entry."
  BY_CORRECTION = "This entry is already paid, so its amount changes only by a correction on the Payments page."
  PAID_BY_CARD = "This entry was paid by card, so its payment can't be changed by hand. Refund it in Stripe instead."

  EMAIL_TAKEN = "This entry can't come back, because its email is already registered for this tournament."
  COMP_HAS_NO_AMOUNT = "This entry is a comp, so there is no amount to correct."
  COMP_HAS_NO_REFUND = "This entry is a comp, so there is no money to give back. Cancel it instead."
  COMP_SWITCH = "To change between a comp and a payment, set the entry to Unpaid first. Then mark it paid again."

  class Invalid < StandardError; end

  # A window from before pages said whether a person typed the amount. It filled in $300 by itself.
  class PageOutdated < StandardError; end

  # Nothing says what this entry owes. Staff have to type it.
  class Unknown < StandardError
    def initialize(message = CHECK_AMOUNT) = super
  end

  # The entry changed after the page that is changing its payment was opened.
  class EntryChanged < StandardError; end

  # The window showed another figure than the one that is owed now.
  class Changed < StandardError
    attr_reader :due_cents, :shown_cents

    def initialize(due_cents, shown_cents)
      @due_cents = due_cents
      @shown_cents = shown_cents
      super("The amount is now #{PaidAmount.dollars(due_cents)}, not #{PaidAmount.dollars(shown_cents)}. Nothing was saved. Check it and confirm again.")
    end
  end

  def self.dollars(cents) = "$#{format('%.2f', cents / 100.0)}"

  included do
    validates :payment_amount_cents,
              numericality: { only_integer: true, greater_than_or_equal_to: 0, less_than_or_equal_to: MOST_CENTS },
              allow_nil: true, if: :will_save_change_to_payment_amount_cents?
    has_many :card_payments, -> { card_money_kept }, class_name: "PaymentAttempt", inverse_of: false
    before_update :date_the_undone_payment
    after_update :carry_to_linked
    # The one rule for which comps count, in every report: marked paid, and still in the event. See `counted_comp?`.
    scope :counted_comps, lambda {
      where(payment_status: "paid").where("#{table_name}.registration_status IS DISTINCT FROM 'cancelled'")
                                   .where("#{table_name}.payment_type IS DISTINCT FROM 'sponsor'")
                                   .where("COALESCE(NULLIF(#{table_name}.payment_method, ''), #{table_name}.payment_type) = 'comp'")
    }
    attr_accessor :historical_import # Set by the importers, which copy what another system recorded.
  end

  # What this entry owes, extras included. Nil when nothing says. Then nobody is charged, and staff type the amount.
  def amount_due_cents = price_owed(payment_amount_cents)

  # The price this entry was agreed at. Nil when none was saved.
  def agreed_price_cents = agreed_amount_cents || (payment_amount_cents unless payment_undone?)

  # Saves that price before someone goes to pay it. The amount of an undone payment stays on record beside it.
  def agreed_price_attributes(cents) = payment_undone? ? { agreed_amount_cents: cents } : { payment_amount_cents: cents }

  # What an organizer typed, in whole cents. Nil when they typed nothing.
  def self.typed(raw)
    return if raw.nil? || (raw.is_a?(String) && raw.strip.empty?)

    digits = raw.to_s.strip
    cents = digits.to_i if (raw.is_a?(Integer) || raw.is_a?(String)) && digits.match?(/\A\d{1,10}\z/)
    raise Invalid, "Payment amount must be a non-negative integer (in cents)" if cents.nil? || cents > MOST_CENTS

    cents
  end

  # An entry let in for free. How it was marked paid decides, not how it was going to be paid.
  def self.comp?(payment_method, payment_type) = (payment_method.presence || payment_type) == "comp"

  # The amount every report counts. A sponsored entry is paid through its sponsor, so it counts nothing here.
  def self.booked(amount_cents:, payment_status:, payment_type:, payment_method:, entry_fee:)
    return 0 if payment_type == "sponsor" || comp?(payment_method, payment_type)
    return amount_cents unless amount_cents.nil?

    payment_status.in?(CHARGED) ? entry_fee.to_i : 0
  end

  # A payment that was undone counts nothing.
  def booked_amount_cents
    return 0 if set_back?

    PaidAmount.booked(amount_cents: (payment_amount_cents unless filled_in_amount?), payment_status: payment_status,
                      payment_type: payment_type, payment_method: payment_method, entry_fee: tournament&.entry_fee)
  end

  def comp? = PaidAmount.comp?(payment_method, payment_type)

  def paid_comp? = payment_status == "paid" && payment_type != "sponsor" && comp?

  # Counted on its own line in every report. The same rule as the `counted_comps` scope.
  def counted_comp? = paid_comp? && !cancelled?

  # Locks both records of the entry and reads them again. Use it for any change that also reaches the other one.
  def with_entry_lock
    transaction(requires_new: true) do
      Payments::Entry.for(self).lock!
      yield
    end
  end

  # Marks the entry paid by hand and saves it. Answers :accepted, :corrected or :already_paid.
  # `details` are the other columns to save with the payment.
  def accept_payment!(typed_cents: nil, shown_cents: nil, correction: false, seen_updated_at: nil, validate: true, **details)
    with_entry_lock do
      if correction
        check_correction!(typed_cents, seen_updated_at)
        raise Invalid, COMP_HAS_NO_AMOUNT if comp?

        update_columns(payment_amount_cents: typed_cents, updated_at: Time.current)
        other = linked_entry
        # Unpaid means it was paid on one record only, before the two were kept in step. Then it takes the whole payment.
        other&.payment_on_record? ? other.update_columns(payment_amount_cents: typed_cents, updated_at: Time.current) : other&.take_payment_of(self)
        :corrected
      elsif payment_status == "paid"
        linked_entry.take_payment_of(self) if linked_entry && !linked_entry.payment_on_record?
        :already_paid
      elsif !payment_on_record? && linked_entry&.payment_status == "paid"
        # Paid on the other record only, before the two were kept in step.
        take_payment_of(linked_entry)
        :already_paid
      else
        check_first_payment!
        assign_attributes(paid_registration_attributes(details.merge(payment_status: "paid")))
        record_accepted_amount(typed_cents, shown_cents)
        save!(validate: validate)
        :accepted
      end
    end
  end

  # Undoes a payment or a comp recorded by hand. The amount stays on record, and the entry owes its price again.
  # Answers :unpaid, or :unchanged when it wasn't paid.
  def set_unpaid!(seen_updated_at)
    with_entry_lock do
      next :unchanged unless payment_on_record?
      raise Invalid, "This entry's payment was #{payment_status}, so it can't be set to unpaid here." unless payment_status == "paid"

      assign_attributes(payment_status: "unpaid", payment_method: nil, receipt_number: nil, payment_notes: nil)
      check_payment_edit!(seen_updated_at)
      save!
      :unpaid
    end
  end

  # For edit forms, which can also change how and whether the entry was paid. Call it in the lock, after assigning and
  # before saving. An edit never changes the amount of a payment on record.
  def check_payment_edit!(seen_updated_at)
    if (changed & PAYMENT_FACTS).any?
      raise Invalid, PAID_BY_CARD if payment_on_record? && paid_by_card?

      check_page!(seen_updated_at)
      raise Invalid, COMP_SWITCH if payment_status_in_database == "paid" && payment_status == "paid" &&
                                    comp? != PaidAmount.comp?(payment_method_in_database, payment_type_in_database)
      raise Invalid, BY_CORRECTION if payment_on_record? && will_save_change_to_payment_amount_cents?
    end
    # An edit can't settle an amount that still has to be checked.
    raise Invalid, CONFIRM_FIRST if payment_on_record? && payment_status.in?(CHARGED) && !filled_in_amount? && self.class.find(id).filled_in_amount?

    record_accepted_amount
    record_who_took_it if payment_status == "paid" && !payment_on_record? && !paid_by_card?
  end

  # `seen_updated_at` is the entry's `updated_at` on the page. A payment on record can't be changed without it.
  # Call it in the lock.
  def check_page!(seen_updated_at)
    return if seen_updated_at.blank? && !payment_on_record?

    raise EntryChanged unless seen_updated_at.to_s.in?([updated_at_in_database.iso8601(3), updated_at_in_database.utc.iso8601(3)])
  end

  # Leaving the event and getting money back share one day, one reason and one person. They are the cancellation's until
  # money is given back, and the first refund's from then on. The activity log keeps the day and reason of both.
  def money_given_back? = refund_amount_cents.to_i.positive? || payment_status_in_database == "refunded"

  def cancellation_details(admin, reason)
    money_given_back? ? {} : { refund_reason: reason, refunded_at: Time.current, refunded_by: admin }
  end

  def refund_details(admin, reason)
    { refund_reason: reason.presence || refund_reason, refunded_at: first_refunded_at || Time.current, refunded_by: admin }
  end

  # Nil when no money was given back yet, even if a cancellation left its day here.
  def first_refunded_at = (refunded_at if money_given_back?)

  # A refund given by hand. The same for a golfer and a team. Call it in the lock.
  def check_manual_refund!(seen_updated_at)
    who = is_a?(Golfer) ? "golfer" : "team"
    raise Invalid, "This #{who} has already been refunded" if payment_status == "refunded"
    raise Invalid, "This #{who} paid via Stripe. Use the refund action to process through Stripe." if is_a?(Golfer) && card_charged? && payment_status == "paid"
    raise Invalid, PAID_BY_CARD if card_payment_on_record? && payment_status == "paid"
    raise Invalid, COMP_HAS_NO_REFUND if paid_comp?

    check_page!(seen_updated_at)
    raise Invalid, "This #{who} hasn't paid, so there is nothing to refund" unless payment_status == "paid"
  end

  # Everything given back to a golfer once this refund by hand is saved: the whole payment, unless the request says less.
  # Always more than was given back before, and never more than was paid. A team's refund sends only the part given back
  # this time, and StripeReconciler.apply_admin_refund! checks it against the same two figures. Call it in the lock.
  def manual_refund_total!(sent)
    before, paid = given_back_cents, booked_amount_cents
    raise Invalid, "Nothing was paid for this entry, so there is no money to give back. Cancel it instead." unless paid.positive?
    raise Invalid, "The whole payment was already given back, so there is nothing left to refund. Cancel the entry instead." if before >= paid

    total = PaidAmount.typed(sent) || paid
    return total if total > before && total <= paid

    raise Invalid, "The total given back has to be more than #{PaidAmount.dollars(before)} and no more than the #{PaidAmount.dollars(paid)} that was paid."
  end

  # On either record: the two can differ on a refund from before they were kept in step.
  def given_back_cents = [self, linked_entry].compact.map { |record| record.refund_amount_cents.to_i }.max

  # A correction changes the amount of a payment that is on record, from the page that shows it. It never takes a first
  # payment. Call it in the lock, before assigning anything.
  def check_correction!(cents, seen_updated_at)
    raise EntryChanged unless payment_status_in_database == "paid"

    check_page!(seen_updated_at)
    raise Invalid, "Type the amount that was paid." if cents.nil?
    raise Invalid, PAID_BY_CARD if paid_by_card?
    raise Invalid, "#{PaidAmount.dollars(given_back_cents)} was already given back, so the amount paid can't be less than that." if cents < given_back_cents
  end

  # The windows that take a payment are for an entry nobody has paid. Bringing back a refunded one is an edit.
  def check_first_payment!
    return unless payment_on_record?

    raise Invalid, "This entry's payment was #{payment_status_in_database}, so it can't be taken here. Edit the entry to change its payment."
  end

  # Paid, refunded or disputed.
  def payment_on_record? = NOT_PAID.exclude?(payment_status_in_database)

  # For new entries, and for edits that may also mark the entry paid. Call it after assigning and before saving.
  def record_accepted_amount(typed_cents = nil, shown_cents = nil)
    return if payment_status != "paid" || payment_status_in_database == "paid" || payment_type == "sponsor"
    if paid_by_card?
      raise Invalid, PAID_BY_CARD if comp?

      return restore_card_payment(typed_cents)
    end
    return record_comp if comp?

    # An edit that sends the amount empty typed none, so the saved one still stands.
    self.payment_amount_cents = payment_amount_cents_in_database if payment_amount_cents.nil?
    assigned = typed_cents.nil? && will_save_change_to_payment_amount_cents?
    # An edit can send the amount taken along, so the price is the one owed before it.
    self.agreed_amount_cents = new_record? ? amount_due_cents : price_owed(payment_amount_cents_in_database)
    amount = typed_cents || (assigned ? payment_amount_cents : agreed_amount_cents)
    raise Unknown if amount.nil?
    raise Changed.new(amount, shown_cents) if typed_cents.nil? && shown_cents && shown_cents != amount

    # One already assigned by an edit is left alone, so the validation still sees what was sent.
    self.payment_amount_cents = amount unless assigned
  end

  # Being paid also confirms an entry that was only waiting for its payment.
  def paid_registration_attributes(attributes)
    registration_status == "pending" ? attributes.merge(registration_status: "confirmed") : attributes
  end

  # Not paid now, but it was once. The saved amount is then money that was recorded, not the price.
  def set_back?
    payment_status_in_database.in?(NOT_PAID) && (payment_verified_at_in_database || paid_at_in_database).present?
  end

  # The same, for a record whose history says more than its dates. See Golfer.
  def payment_undone? = set_back?

  # Set back to unpaid, with the price it was agreed at on record.
  def owes_agreed_price? = agreed_amount_cents.present? && NOT_PAID.include?(payment_status_in_database)

  # Takes over the payment recorded on the linked golfer or registration.
  def take_payment_of(other)
    # A payment from before agreed prices were kept must not replace what the team still owed.
    if is_a?(Registration) && !payment_on_record? && other.agreed_amount_cents.nil?
      other.update_columns(agreed_amount_cents: amount_due_cents)
    end
    columns = other.attributes.slice(*PAYMENT_COLUMNS)
    # An older comp can say so only in its type, which isn't copied.
    columns["payment_method"] = "comp" if other.paid_comp?
    columns["registration_status"] = "confirmed" if columns["payment_status"] == "paid" && registration_status == "pending"
    update_columns(columns.merge("updated_at" => Time.current))
  end

  # Saved only when a card payment went through.
  def card_charged? = stripe_payment_intent_id.present?

  # Any sign of a card payment, on either record of the entry. Then the money goes back in Stripe, never by hand.
  # A checkout someone opened and left is no payment, and neither is one that was given back in full beside another payment.
  def card_payment_on_record?
    [self, linked_entry].compact.any? do |record|
      record.card_charged? || record.stripe_card_last4.present? || record.stripe_card_brand.present? || record.payment_method == "stripe" || record.card_payments.any?
    end
  end

  # Only golfers were paid through the old window. See Golfer.
  def filled_in_amount? = false

  private

  def linked_entry = is_a?(Golfer) ? registration : golfer

  def paid_by_card? = [self, linked_entry].compact.any?(&:card_charged?)

  def carry_to_linked
    return if settling_payment || !(saved_change_to_payment_status? || saved_change_to_registration_status?) || (other = linked_entry).nil?

    carry_payment_to(other) if saved_change_to_payment_status?
    carry_cancellation_to(other) if saved_change_to_registration_status?
  end

  def carry_payment_to(other)
    carried = case payment_status
              # Two payments recorded apart are left alone. A refund that is taken back is taken back on both.
              when "paid" then !other.payment_on_record? || other.payment_status == payment_status_before_last_save
              when "refunded" then other.payment_status != "refunded"
              when *NOT_PAID then other.payment_on_record?
              end
    other.take_payment_of(self) if carried
  end

  def carry_cancellation_to(other)
    return if cancelled? == other.cancelled? || !(cancelled? || registration_status_before_last_save == "cancelled")

    other.leave_place! if cancelled?
    leaving = other.money_given_back? && !money_given_back? ? {} : attributes.slice(*LEAVING_COLUMNS)
    other.update_columns(**leaving, registration_status: registration_status, updated_at: Time.current)
  rescue ActiveRecord::RecordNotUnique
    # The other record's email signed up again while this entry was cancelled. Nothing is saved on either.
    raise Invalid, EMAIL_TAKEN
  end

  # An edit that marks the entry paid is this person's payment, not the one of whoever took an earlier, undone one.
  def record_who_took_it
    self.paid_at = self.payment_verified_at = Time.current
    self.payment_verified_by_id = Current.user&.id
    self.payment_verified_by_name = Current.user&.name || Current.user&.email
  end

  def record_comp
    self.agreed_amount_cents = new_record? ? amount_due_cents : price_owed(payment_amount_cents_in_database)
    self.payment_amount_cents = 0
    # The method is what a linked record takes over, so it has to say so itself.
    self.payment_method = "comp"
  end

  # An older version let a captured card payment be set to unpaid. Marking it paid again brings back what was charged.
  def restore_card_payment(typed_cents)
    charged = payment_amount_cents_in_database
    raise Invalid, PAID_BY_CARD if charged.nil? || NOT_PAID.exclude?(payment_status_in_database)
    if typed_cents && typed_cents != charged
      on_record = EntryAmounts.view_for(Current.user, tournament) == :all ? "$#{format('%.2f', charged / 100.0)}" : "a different amount"
      raise Invalid, "This entry was paid by card, and #{on_record} is on record. " \
                     "Edit the entry and set it to Paid to bring that back, or refund it in Stripe."
    end

    self.payment_amount_cents = charged
  end

  # A price set by hand on an entry that isn't paid answers what it owes, so no undone payment is in the way any more.
  def date_the_undone_payment
    return if historical_import || NOT_PAID.exclude?(payment_status)

    if will_save_change_to_payment_amount_cents?
      self.payment_verified_at = self.paid_at = nil unless will_save_change_to_payment_verified_at?
      self.agreed_amount_cents = nil unless will_save_change_to_agreed_amount_cents?
    elsif NOT_PAID.exclude?(payment_status_in_database)
      self.payment_verified_at = payment_verified_at_in_database || paid_at_in_database || Time.current
      self.paid_at = nil
    end
  end
end
