# frozen_string_literal: true

# The one rule for the money booked when an organizer marks an entry paid. Golfer and Registration share it.
#
# - The amount is written once, when the entry goes from not paid to paid. Marking a paid entry paid again
#   changes nothing, unless the organizer sends a correction.
# - It is the amount the organizer typed. If they typed none, it is what the entry owes at that moment.
#   The payment method makes no difference: a comp is booked at the entry's price, like cash.
# - A window that showed what is owed sends that figure along. If the entry owes something else by now,
#   nothing is saved and the organizer is asked again, so no figure is booked that they didn't see.
# - Zero is an amount. Only a missing one falls back.
# - Every report reads `booked_amount_cents`. Old payments saved without an amount count at the event's fee,
#   and nothing fills them in later.
# - A golfer set back to unpaid owes what the event charges today, extras included. The amount that was taken
#   stops counting: it may have been typed by mistake, and nothing says what was owed before it.
module PaidAmount
  extend ActiveSupport::Concern

  MOST_CENTS = 2_147_483_647 # What the column holds.
  CHARGED = %w[paid refunded].freeze

  class Invalid < StandardError; end

  # A window from before pages said whether a person typed the amount. It filled in $300 by itself.
  class PageOutdated < StandardError; end

  # The window showed another figure than the one that is owed now.
  class Changed < StandardError
    attr_reader :due_cents, :shown_cents

    def initialize(due_cents, shown_cents)
      @due_cents = due_cents
      @shown_cents = shown_cents
      super("The amount is now #{dollars(due_cents)}, not #{dollars(shown_cents)}. Nothing was saved. Check it and confirm again.")
    end

    private

    def dollars(cents) = "$#{format('%.2f', cents / 100.0)}"
  end

  included do
    validates :payment_amount_cents,
              numericality: { only_integer: true, greater_than_or_equal_to: 0, less_than_or_equal_to: MOST_CENTS },
              allow_nil: true, if: :will_save_change_to_payment_amount_cents?
    before_update :forget_taken_amount

    # The amount that stopped counting, when this save set a paid entry back to unpaid.
    attr_reader :forgotten_amount_cents
  end

  # What an organizer typed, in whole cents. Nil when they typed nothing.
  def self.typed(raw)
    return if raw.nil? || (raw.is_a?(String) && raw.strip.empty?)

    digits = raw.to_s.strip
    cents = digits.to_i if (raw.is_a?(Integer) || raw.is_a?(String)) && digits.match?(/\A\d{1,10}\z/)
    raise Invalid, "Payment amount must be a non-negative integer (in cents)" if cents.nil? || cents > MOST_CENTS

    cents
  end

  # The amount every report counts. A sponsored entry is paid through its sponsor, so it counts nothing here.
  def self.booked(amount_cents:, payment_status:, payment_type:, entry_fee:)
    return 0 if payment_type == "sponsor"
    return amount_cents unless amount_cents.nil?

    payment_status.in?(CHARGED) ? entry_fee.to_i : 0
  end

  def booked_amount_cents
    PaidAmount.booked(amount_cents: payment_amount_cents, payment_status: payment_status,
                      payment_type: payment_type, entry_fee: tournament&.entry_fee)
  end

  # Marks the entry paid by hand and saves it. Answers :accepted, :corrected or :already_paid.
  # `details` are the other columns to save with the payment.
  def accept_payment!(typed_cents: nil, shown_cents: nil, correction: false, validate: true, **details)
    with_lock do
      if payment_status != "paid"
        assign_attributes(paid_registration_attributes(details.merge(payment_status: "paid")))
        record_accepted_amount(typed_cents, shown_cents)
        save!(validate: validate)
        :accepted
      elsif correction && typed_cents
        raise Invalid, "This entry was paid by card, so its amount can't be changed here. Refund it in Stripe instead." if stripe_payment_intent_id.present?

        update_columns(payment_amount_cents: typed_cents, updated_at: Time.current)
        :corrected
      else
        :already_paid
      end
    end
  end

  # For edits and new entries that may also mark the entry paid. Call it after assigning and before saving.
  def record_accepted_amount(typed_cents = nil, shown_cents = nil)
    return if payment_status != "paid" || payment_status_in_database == "paid" || payment_type == "sponsor"

    # An edit that sends the amount empty typed none, so the saved one still stands.
    self.payment_amount_cents = payment_amount_cents_in_database if payment_amount_cents.nil?
    assigned = typed_cents.nil? && will_save_change_to_payment_amount_cents?
    amount = typed_cents || (assigned ? payment_amount_cents : amount_due_cents)
    raise Changed.new(amount, shown_cents) if typed_cents.nil? && shown_cents && shown_cents != amount

    # One already assigned by an edit is left alone, so the validation still sees what was sent.
    self.payment_amount_cents = amount unless assigned
  end

  # Being paid also confirms an entry that was only waiting for its payment.
  def paid_registration_attributes(attributes)
    registration_status == "pending" ? attributes.merge(registration_status: "confirmed") : attributes
  end

  private

  # A team on its own isn't a golfer record. It keeps its amount, because organizers can also set that by hand.
  def forget_taken_amount
    return unless will_save_change_to_payment_status? && payment_status_in_database == "paid" && payment_status.in?(%w[unpaid pending])
    return if is_a?(Registration) && golfer_id.nil?
    return if will_save_change_to_payment_amount_cents?

    @forgotten_amount_cents = payment_amount_cents
    self.payment_amount_cents = nil
  end
end
