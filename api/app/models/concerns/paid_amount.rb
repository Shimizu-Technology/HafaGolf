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
# - Only a refund or a correction changes an amount that was received. Setting an entry back to unpaid leaves it
#   on record, with the day it was recorded. That day tells it apart from a price, so it is never charged.
#   A golfer then owes what the event charges today, extras included. For a team, or for a captured card payment,
#   nothing says what is owed: `amount_due_cents` is nil, nobody can pay online, and staff type the amount.
module PaidAmount
  extend ActiveSupport::Concern

  MOST_CENTS = 2_147_483_647 # What the column holds.
  CHARGED = %w[paid refunded].freeze
  NOT_PAID = [nil, "", "unpaid", "pending"].freeze

  CHECK_AMOUNT = "Check the amount: an earlier payment was recorded for this entry and then undone, so what it owes isn't known. " \
                 "Type the amount that was paid."
  PAID_BY_CARD = "This entry was paid by card, so its payment can't be changed by hand. Refund it in Stripe instead."

  class Invalid < StandardError; end

  # A window from before pages said whether a person typed the amount. It filled in $300 by itself.
  class PageOutdated < StandardError; end

  # Nothing says what this entry owes. Staff have to type it.
  class Unknown < StandardError
    def initialize(message = CHECK_AMOUNT) = super
  end

  # The entry changed after the page that is undoing its payment was opened.
  class EntryChanged < StandardError; end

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
    before_update :date_the_undone_payment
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

  # A payment that was undone counts nothing.
  def booked_amount_cents
    return 0 if set_back?

    PaidAmount.booked(amount_cents: (payment_amount_cents unless filled_in_amount?), payment_status: payment_status,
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
        raise Invalid, PAID_BY_CARD if card_charged?

        update_columns(payment_amount_cents: typed_cents, updated_at: Time.current)
        :corrected
      else
        :already_paid
      end
    end
  end

  # For edit forms, which can also change the payment status. Call it in the lock, after assigning and before saving.
  # `seen_updated_at` is the entry's `updated_at` on the page. Undoing a payment needs it, so nobody undoes one they haven't seen.
  def check_payment_edit!(seen_updated_at)
    if will_save_change_to_payment_status? && NOT_PAID.exclude?(payment_status_in_database)
      raise Invalid, PAID_BY_CARD if card_charged?
      raise EntryChanged unless seen_updated_at.to_s.in?([updated_at_in_database.iso8601(3), updated_at_in_database.utc.iso8601(3)])
    end
    record_accepted_amount
  end

  # For new entries, and for edits that may also mark the entry paid. Call it after assigning and before saving.
  def record_accepted_amount(typed_cents = nil, shown_cents = nil)
    return if payment_status != "paid" || payment_status_in_database == "paid" || payment_type == "sponsor"
    return restore_card_payment(typed_cents) if card_charged?

    # An edit that sends the amount empty typed none, so the saved one still stands.
    self.payment_amount_cents = payment_amount_cents_in_database if payment_amount_cents.nil?
    assigned = typed_cents.nil? && will_save_change_to_payment_amount_cents?
    amount = typed_cents || (assigned ? payment_amount_cents : amount_due_cents)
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

  # Saved only when a card payment went through.
  def card_charged? = stripe_payment_intent_id.present?

  # Only golfers were paid through the old window. See Golfer.
  def filled_in_amount? = false

  private

  # An older version let a captured card payment be set to unpaid. Marking it paid again brings back what was charged.
  def restore_card_payment(typed_cents)
    charged = payment_amount_cents_in_database
    raise Invalid, PAID_BY_CARD if charged.nil? || NOT_PAID.exclude?(payment_status_in_database)
    raise Invalid, "This entry was paid by card, and $#{format('%.2f', charged / 100.0)} is on record. " \
                   "Edit the entry and set it to Paid to bring that back, or refund it in Stripe." if typed_cents && typed_cents != charged

    self.payment_amount_cents = charged
  end

  # A price set by hand on an entry that isn't paid answers what it owes, so no undone payment is in the way any more.
  def date_the_undone_payment
    return unless NOT_PAID.include?(payment_status)

    if will_save_change_to_payment_amount_cents?
      self.payment_verified_at = self.paid_at = nil unless will_save_change_to_payment_verified_at?
    elsif NOT_PAID.exclude?(payment_status_in_database)
      self.payment_verified_at = payment_verified_at_in_database || paid_at_in_database || Time.current
      self.paid_at = nil
    end
  end
end
