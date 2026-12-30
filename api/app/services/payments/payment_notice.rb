# frozen_string_literal: true

module Payments
  # Takes a checkout the processor says is paid and finds the entry it belongs to, inside one organization.
  # It also knows checkouts from before attempts were kept, so none of those payments is skipped.
  class PaymentNotice
    def self.record(session, organization_id:, origin:, card: {}, via: nil)
      new(session, organization_id).record(origin: origin, card: card, via: via)
    end

    def self.metadata(session, key)
      data = session.respond_to?(:metadata) ? session.metadata : nil
      return unless data

      value = data.respond_to?(:[]) ? data[key] || data[key.to_s] : (data.public_send(key) if data.respond_to?(key))
      value.to_s.presence
    end

    def initialize(session, organization_id)
      @session = session
      @organization_id = organization_id
    end

    def record(origin:, card:, via:)
      attempt, entry_record = TenantContext.with_organization(@organization_id) { find }
      return removed_entry(attempt, origin) if attempt && entry_record.nil?
      return EntryPayments::Receipt.new(code: :unknown) unless entry_record

      EntryPayments.new(entry_record.class, entry_record.id, @organization_id)
                   .record_payment(@session, origin: origin, attempt: attempt, card: card, via: via)
    end

    private

    def find
      attempts = PaymentAttempt.where(organization_id: @organization_id)
      attempt = attempts.find_by(checkout_session_id: @session.id)
      # Paid before we heard the checkout had been made.
      attempt ||= attempts.find_by(id: metadata(:payment_attempt_id), checkout_session_id: nil) if metadata(:payment_attempt_id)
      return [attempt, attempt.golfer || attempt.registration] if attempt

      [nil, entry_with_this_session || entry_named_in_metadata || golfer_from_embedded_checkout]
    end

    def golfers = Golfer.joins(:tournament).where(tournaments: { organization_id: @organization_id }).readonly(false)
    def registrations = Registration.where(organization_id: @organization_id)

    def entry_with_this_session
      golfers.find_by(stripe_checkout_session_id: @session.id) || registrations.find_by(stripe_checkout_session_id: @session.id)
    end

    def entry_named_in_metadata
      if metadata(:registration_id)
        registrations.find_by(id: metadata(:registration_id))
      elsif metadata(:golfer_id)
        golfers.find_by(id: metadata(:golfer_id))
      end
    end

    # The old embedded page took the payment before anything was saved, so the golfer is made from what it sent.
    # That page is gone, but one opened before then can still be paid.
    def golfer_from_embedded_checkout
      return if metadata(:registration_id) || metadata(:golfer_id)
      return unless metadata(:organization_id) == @organization_id.to_s && metadata(:golfer_email)

      tournament = Tournament.where(organization_id: @organization_id).find_by(id: metadata(:tournament_id))
      return unless tournament

      ActiveRecord::Base.transaction(requires_new: true) do
        tournament.lock!
        existing = tournament.golfers.where(email: metadata(:golfer_email)).where.not(registration_status: "cancelled").where.not(registration_source: "admin").first
        next existing if existing

        golfer = tournament.golfers.new(
          name: metadata(:golfer_name), email: metadata(:golfer_email), phone: metadata(:golfer_phone), mobile: metadata(:golfer_mobile),
          company: metadata(:golfer_company), address: metadata(:golfer_address), payment_type: "stripe", payment_status: "unpaid",
          waiver_accepted_at: Time.current, stripe_checkout_session_id: @session.id
        )
        # That page never asked for the division. The money is in, so a missing answer must not lose the golfer.
        golfer.valid?
        golfer.save!(validate: false)
        golfer
      end
    end

    # The entry was deleted while its checkout was open. The payment is kept for the organizer.
    def removed_entry(attempt, origin)
      TenantContext.with_organization(@organization_id) do
        attempt.with_lock do
          next EntryPayments::Receipt.new(code: :already, attempt: attempt) if attempt.paid?

          intent = value(:payment_intent)
          paid_cents = value(:amount_total) || attempt.amount_cents
          attempt.update!(status: "paid", checkout_session_id: @session.id, account_origin: attempt.account_origin || origin,
                          payment_intent_id: intent.respond_to?(:id) ? intent.id : intent, paid_amount_cents: paid_cents,
                          paid_at: Time.current, review_reason: "entry_removed", checkout_params: nil)
          ActivityLog.log(admin: nil, action: "payment_needs_review", tournament: attempt.tournament,
                          details: "A payment of $#{format('%.2f', paid_cents.to_i / 100.0)} came in for an entry that was deleted",
                          metadata: { payment_attempt_id: attempt.id, payment_intent_id: attempt.payment_intent_id })
          EntryPayments::Receipt.new(code: :extra, attempt: attempt)
        end
      end
    end

    # A notice doesn't always carry every field, and asking for a missing one raises.
    def value(name) = (@session.public_send(name) if @session.respond_to?(name))
    def metadata(key) = self.class.metadata(@session, key)
  end
end
