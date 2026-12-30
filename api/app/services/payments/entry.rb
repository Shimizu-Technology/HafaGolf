# frozen_string_literal: true

module Payments
  # What one person pays for: a golfer, a team registration, or both when an imported golfer is linked
  # to one. Both rows are one entry, with one price and one payment.
  class Entry
    attr_reader :golfer, :registration

    def self.for(record)
      record.is_a?(Registration) ? new(golfer: record.golfer, registration: record) : new(golfer: record, registration: record.registration)
    end

    def initialize(golfer:, registration:)
      @golfer = golfer
      @registration = registration
    end

    def records = [golfer, registration].compact

    # The one checkout, its metadata and the receipt are about. Older code looks it up the same way.
    def primary = golfer || registration

    def tournament = primary.tournament

    # The registration is the one organizers edit, so it decides the price of a linked pair.
    def deciding = registration || golfer
    def amount_due_cents = deciding.amount_due_cents
    def amount_lines = deciding.amount_lines
    def agreed_cents = deciding.agreed_price_cents

    # Always golfer first, then registration, so two requests can't wait for each other.
    def lock!
      records.each(&:lock!)
      self
    end

    # The same locks, without reloading rows that hold unsaved changes.
    def lock_rows
      records.each { |record| record.class.unscoped.where(id: record.id).lock.pick(:id) }
    end

    # The organizer's own payment page for this entry. A walk-in has its own, and nobody else is sent there.
    def outside_page_url(config)
      walk_in = primary.payment_type == "walk_in" || (!tournament.registration_open? && tournament.walkin_registration_open?)
      (tournament.walkin_swipe_simple_url.presence if walk_in) || tournament.swipe_simple_url.presence ||
        (config.external_walkin_url.presence if walk_in) || config.external_checkout_url.presence
    end

    def paid? = payment_status?("paid")
    def refunded? = payment_status?("refunded", "disputed")
    def settled? = paid? || refunded?
    def pending? = payment_status?("pending")
    def cancelled? = entered?("cancelled")
    def waitlist? = entered?("waitlist")

    # What the page behind a payment link says. Staff can send a link only while this is "unpaid".
    def payment_state
      if paid? then "paid"
      elsif refunded? then "closed"
      elsif cancelled? then "cancelled"
      elsif waitlist? then "waitlist"
      elsif pending? || records.any? { |record| record.open_outside_payments.any? } then "checking"
      else "unpaid"
      end
    end

    def attempts
      [(PaymentAttempt.where(golfer_id: golfer.id) if golfer),
       (PaymentAttempt.where(registration_id: registration.id) if registration)].compact.reduce(:or)
    end

    # Checkouts made before attempts were kept. They are taken in the first time the entry is touched.
    def unrecorded_session_ids
      ids = records.select { |record| record.stripe_payment_intent_id.blank? && !record.payment_status.in?(%w[refunded disputed]) }
                   .filter_map(&:stripe_checkout_session_id).uniq.reject { |id| id.start_with?("test_") }
      ids - PaymentAttempt.where(checkout_session_id: ids).pluck(:checkout_session_id)
    end

    # Sent to an outside payment page before attempts were kept.
    def unrecorded_outside? = pending? && !settled? && !attempts.open.exists?(kind: "external")

    def unfinished_payment?(ignore_outside: false)
      open = attempts.open
      open = open.where.not(kind: "external") if ignore_outside
      open.exists? || unrecorded_session_ids.any? || (!ignore_outside && unrecorded_outside?)
    end

    # Already has this very payment, for example from a notice handled before attempts were kept.
    def holds_payment?(payment_intent_id)
      records.any? do |record|
        next false unless PayableEntry::SETTLED.include?(record.payment_status)
        next record.stripe_payment_intent_id == payment_intent_id if record.stripe_payment_intent_id.present?

        # A refund or dispute notice can arrive before the payment's own.
        record.payment_type == "stripe" && (record.payment_status != "paid" || record.payment_method == "stripe")
      end
    end

    private

    def payment_status?(*values) = records.any? { |record| record.payment_status.in?(values) }
    def entered?(value) = records.any? { |record| record.registration_status == value }
  end
end
