# frozen_string_literal: true

# Shared by Golfer and Registration. Keeps an open checkout and the entry it is for in step:
# a price, a cancellation or a hand-recorded payment can't be saved while someone can still pay online.
# Every admin screen saves through here, so none of them can miss it. BaseController closes the
# checkout and runs the action again.
module PayableEntry
  extend ActiveSupport::Concern

  SETTLED = %w[paid refunded disputed].freeze

  included do
    # Set by Payments::EntryPayments, which has already dealt with the open attempt.
    attr_accessor :settling_payment

    # Started on the organizer's own payment page. Nobody knows yet whether it was finished there.
    has_many :open_outside_payments, -> { open.where(kind: "external") }, class_name: "PaymentAttempt", inverse_of: false

    before_update :require_closed_checkout
    before_destroy :require_closed_checkout_to_destroy, prepend: true
    after_update :finish_outside_payment
  end

  # What was really charged for this entry's payment. It can differ from the agreed price, which is never overwritten.
  # Nil for an older payment saved without an amount.
  def charged_cents
    if stripe_payment_intent_id.present?
      charged = PaymentAttempt.where(payment_intent_id: stripe_payment_intent_id, status: "paid").pick(:paid_amount_cents)
      return charged if charged.to_i.positive?
    end
    payment_amount_cents
  end

  private

  def require_closed_checkout
    reason = checkout_ending_change
    return if reason.nil? || settling_payment || Current.open_checkout_allowed

    refuse_open_checkout(reason)
  end

  def require_closed_checkout_to_destroy
    refuse_open_checkout(:removed) unless settling_payment
  end

  def refuse_open_checkout(reason)
    entry = Payments::Entry.for(self)
    # A checkout that is being started holds the same rows, so this waits for it and then sees it.
    entry.lock_rows
    return unless entry.unfinished_payment?(ignore_outside: reason == :paid_by_hand)

    raise Payments::OpenCheckoutError.new(self, reason)
  end

  def checkout_ending_change
    was_settled = SETTLED.include?(payment_status_in_database)
    if will_save_change_to_registration_status? && %w[cancelled waitlist].include?(registration_status)
      # A refund of a payment that is in also cancels the entry. Nothing is left to pay.
      registration_status == "cancelled" && was_settled && %w[refunded disputed].include?(payment_status) ? nil : :ended
    elsif will_save_change_to_payment_status? && payment_status == "paid"
      :paid_by_hand
    elsif will_save_change_to_payment_amount_cents? && !was_settled
      :price
    end
  end

  # The organizer checked their account and marked it paid, so the trip to the outside page is over.
  def finish_outside_payment
    return unless saved_change_to_payment_status? && payment_status == "paid" && !settling_payment

    Payments::Entry.for(self).attempts.open.where(kind: "external").find_each do |attempt|
      attempt.update!(status: "paid", paid_at: Time.current, paid_amount_cents: payment_amount_cents,
                      closed_at: Time.current, closed_reason: "marked_paid",
                      closed_by_id: Current.user&.id, closed_by_name: Current.user&.name.presence || Current.user&.email)
    end
  end
end
