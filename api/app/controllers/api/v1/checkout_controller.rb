# frozen_string_literal: true

module Api
  module V1
    class CheckoutController < BaseController
      skip_before_action :authenticate_user!
      skip_around_action :with_tenant_rls_context

      # POST /api/v1/checkout
      # Opens the card payment page for a golfer or team registration, or gives back the one already open.
      # Keyed on the record's own `payment_token`, never on a raw id.
      def create
        start_payment("stripe")
      end

      # POST /api/v1/checkout/embedded
      # The old embedded page took a payment before anything was saved, so it could not keep to one payment
      # per entry. No page of ours calls it. An old copy of the site that still does is told what to do.
      def create_embedded
        render json: { error: "This page has been updated since you opened it. Refresh it to register. Nothing was saved or charged.", code: "page_outdated" }, status: :gone
      end

      # POST /api/v1/checkout/swipe_simple
      # Sends a golfer or team to the organizer's outside payment page. After that only the organizer
      # can tell whether they paid, so it is offered once.
      def swipe_simple_redirect
        start_payment("external")
      end

      # POST /api/v1/checkout/confirm
      # Called by the page people land on after paying. The processor is asked, and its answer is saved.
      def confirm
        session_id = params[:session_id].to_s
        return render json: { error: "Session ID is required" }, status: :bad_request if session_id.blank?

        attempt, record = find_by_session(session_id)
        organization = attempt&.organization || record&.tournament&.organization || resolve_public_organization
        return render_session_not_found unless organization
        return unless verify_tenant_match!(organization.id, status: :not_found, message: "Session not found")

        session, origin, card = session_id.start_with?("test_") ? simulated_session(session_id, organization, attempt, record) : paid_session(session_id, organization, attempt)
        return if performed?

        receipt = Payments::PaymentNotice.record(session, organization_id: organization.id, origin: origin, card: card,
                                                 via: origin == "platform_test" && session_id.start_with?("test_") ? "SIMULATED PAYMENT (Test Mode)" : "Paid via Stripe")
        return render_session_not_found if receipt.code == :unknown

        render_confirmed(receipt, organization, test_mode: session_id.start_with?("test_"))
      rescue Stripe::StripeError => e
        Rails.logger.error("Stripe verification error: #{e.message}")
        render json: { error: "We couldn't check this payment with Stripe. Please try again." }, status: :unprocessable_entity
      end

      # GET /api/v1/checkout/session/:session_id
      def session_status
        attempt, record = find_by_session(params[:session_id].to_s)
        organization = attempt&.organization || record&.tournament&.organization || resolve_public_organization
        return render_session_not_found unless organization
        return unless verify_tenant_match!(organization.id, status: :not_found, message: "Session not found")

        _adapter, session = read_session(params[:session_id].to_s, organization, attempt)
        return if performed?

        render json: {
          session_id: session.id,
          payment_status: session.payment_status,
          status: session.status,
          golfer_id: record.is_a?(Golfer) ? record.id : nil,
          registration_id: record.is_a?(Registration) ? record.id : nil,
          golfer_name: record && TenantContext.with_organization(organization.id) { record.name },
          amount_total: session.amount_total
        }
      rescue Stripe::StripeError
        render_session_not_found
      end

      private

      def start_payment(kind)
        return render json: { error: "Payment token is required" }, status: :bad_request if params[:payment_token].to_s.strip.blank?

        record = find_by_payment_token(params[:payment_token])
        return render json: { error: "Registration not found" }, status: :not_found unless record
        return unless verify_tenant_match!(record.tournament.organization_id, status: :not_found, message: "Registration not found")

        # The page sends the amount on its Pay button, so nobody is sent to pay one they haven't seen.
        answer = Payments::EntryPayments.for(record, organization_id: record.tournament.organization_id)
                                        .start(kind: kind, expected_amount: params[:expected_amount_cents])
        render_payment_answer(answer, record)
      end

      def render_session_not_found
        render json: { error: "Session not found" }, status: :not_found
      end

      def find_by_session(session_id)
        return if session_id.blank?

        TenantContext.with_platform_access do
          attempt = PaymentAttempt.includes(:organization, golfer: :tournament, registration: :tournament).find_by(checkout_session_id: session_id)
          record = attempt&.golfer || attempt&.registration ||
                   Golfer.includes(tournament: :organization).find_by(stripe_checkout_session_id: session_id) ||
                   Registration.includes(:team_members, tournament: :organization).find_by(stripe_checkout_session_id: session_id)
          [attempt, record]
        end
      end

      # The checkout as the account that made it sees it.
      def read_session(session_id, organization, attempt)
        adapters = TenantContext.with_organization(organization.id) { Payments::Accounts.for(Organization.find(organization.id), attempt&.account_origin) }
        if adapters.empty?
          render json: { error: "Stripe is not configured" }, status: :service_unavailable
          return
        end

        missing = nil
        adapters.each do |adapter|
          return [adapter, adapter.retrieve_checkout_session(session_id)]
        rescue Stripe::InvalidRequestError => e
          missing = e
        end
        raise missing
      end

      def paid_session(session_id, organization, attempt)
        adapter, session = read_session(session_id, organization, attempt)
        return if performed?

        unless session.payment_status == "paid"
          render json: { success: false, payment_status: session.payment_status, message: "Payment has not been completed yet" }, status: :payment_required
          return
        end

        # A checkout we have no record of is only taken if it was made for this organization.
        if attempt.nil? && Payments::PaymentNotice.metadata(session, :organization_id) != organization.id.to_s
          _, record = find_by_session(session_id)
          unless record
            Rails.logger.warn("Blocked cross-tenant checkout confirm for organization #{organization.id}")
            render_session_not_found
            return
          end
        end

        [session, adapter.account_origin, card_details(adapter, session.payment_intent)]
      end

      def card_details(adapter, payment_intent_id)
        return {} if payment_intent_id.blank?

        method_id = adapter.retrieve_payment_intent(payment_intent_id).payment_method
        card = method_id.present? ? adapter.retrieve_payment_method(method_id).card : nil
        card.present? ? { brand: card.brand, last4: card.last4 } : {}
      rescue Stripe::StripeError => e
        Rails.logger.warn("Could not retrieve card details: #{e.message}")
        {}
      end

      SimulatedSession = Struct.new(:id, :payment_status, :payment_intent, :amount_total, :metadata, keyword_init: true)

      def simulated_session(session_id, organization, attempt, record)
        return render json: { error: "Registration not found for this test session" }, status: :not_found unless record

        amount, allowed = TenantContext.with_organization(organization.id) do
          [Payments::Entry.for(record.class.find(record.id)).amount_due_cents, Organization.find(organization.id).effective_payment_config.effective_test_mode?]
        end
        return render json: { error: "Test mode checkout is disabled for this organization" }, status: :forbidden unless allowed

        [SimulatedSession.new(id: session_id, payment_status: "paid", payment_intent: "test_pi_#{SecureRandom.hex(8)}",
                              amount_total: attempt&.amount_cents || amount, metadata: {}), "platform_test", {}]
      end

      def render_confirmed(receipt, organization, test_mode:)
        message = case receipt.code
                  when :extra then "This payment came in, but the entry was already paid. The organizer can see both payments. Please ask them about the extra one."
                  when :already then "Payment already confirmed!"
                  else test_mode ? "Payment confirmed (test mode - no actual charge)" : "Payment confirmed successfully!"
                  end
        body = { success: true, message: message }
        body[:test_mode] = true if test_mode
        body[:extra_payment] = true if receipt.code == :extra
        TenantContext.with_organization(organization.id) do
          record = receipt.record
          tournament = record ? record.tournament : receipt.attempt.tournament
          if record.is_a?(Registration)
            body[:registration] = RegistrationSerializer.new(record.reload).as_json
          elsif record
            body[:golfer] = GolferSerializer.new(record.reload).as_json
          end
          body[:tournament] = TournamentSerializer.new(tournament).as_json
          body[:tournament_slug] = tournament.slug
        end
        render json: body
      end
    end
  end
end
